import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const root = process.cwd();
// None of the developer's own git settings, such as commit signing.
const env = {
  ...process.env,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
};

let repo: string;

function run(command: string, args: string[], extraEnv: Record<string, string> = {}) {
  const { status, stdout, stderr } = spawnSync(command, args, {
    cwd: repo,
    env: { ...env, ...extraEnv },
    encoding: "utf8",
  });
  return { status, output: stdout + stderr };
}

function git(...args: string[]) {
  const result = run("git", args);
  if (result.status !== 0) throw new Error(result.output);
}

function write(file: string, lines: number) {
  mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  writeFileSync(path.join(repo, file), Array.from({ length: lines }, (_, i) => `${file} ${i}\n`).join(""));
}

function commitAll() {
  git("add", ".");
  git("commit", "--quiet", "-m", "chore: change");
}

beforeEach(() => {
  repo = mkdtempSync(path.join(tmpdir(), "git-checks-"));
  git("init", "--quiet", "--initial-branch=master");
  write("src/old.ts", 700);
  commitAll();
});

afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe("commit-msg hook", () => {
  const commit = (...args: string[]) =>
    run("git", ["-c", `core.hooksPath=${root}/.githooks`, "commit", "--allow-empty", ...args]);

  const longest = `feat: ${"a".repeat(66)}`;

  it.each([
    "feat: add boards",
    "fix(web): keep the focus after an action",
    "feat(api)!: drop v1 routes",
    "docs: F1 events-funnel implementation plan",
    "revert: feat(api): public events list endpoint",
    longest,
  ])("accepts %s", (message) => {
    expect(commit("-m", message)).toMatchObject({ status: 0 });
  });

  it.each([
    ["no type", "add boards"],
    ["an unknown type", "feature: add boards"],
    ["a type in capitals", "Feat: add boards"],
    ["no space after the colon", "feat:add boards"],
    ["no summary", "feat: "],
    ["an empty scope", "feat(): add boards"],
    ["a period at the end", "feat: add boards."],
    ["git's own revert message", 'Revert "feat: add boards"'],
    ["73 characters", `${longest}a`],
  ])("refuses %s", (_, message) => {
    const { status, output } = commit("-m", message);
    expect(status).not.toBe(0);
    expect(output).toContain("Commit refused");
  });

  it.each(["Why it was needed.", "Co-Authored-By: Someone <someone@example.com>"])("refuses a body: %s", (body) => {
    const { status, output } = commit("-m", "feat: add boards", "-m", body);
    expect(status).not.toBe(0);
    expect(output).toContain("Commit refused");
  });

  it("ignores the comments and the diff that git adds in the editor", () => {
    write("src/new.ts", 3);
    git("add", ".");
    // An editor that puts a subject above what git wrote.
    const editor = `sh -c 'printf "feat: add boards\\n" | cat - "$1" > "$1.new" && mv "$1.new" "$1"' --`;
    const result = run("git", ["-c", `core.hooksPath=${root}/.githooks`, "commit", "--verbose"], { GIT_EDITOR: editor });
    expect(result).toMatchObject({ status: 0 });
  });

  it("accepts the message git writes for a merge", () => {
    git("switch", "--quiet", "-c", "feat/a");
    write("src/a.ts", 1);
    commitAll();
    git("switch", "--quiet", "master");
    write("src/b.ts", 1);
    commitAll();
    const merge = run("git", ["-c", `core.hooksPath=${root}/.githooks`, "merge", "--no-ff", "--no-edit", "feat/a"]);
    expect(merge).toMatchObject({ status: 0 });
  });
});

describe("pr-size", () => {
  const size = (labels = "[]") => run("bash", [`${root}/scripts/pr-size.sh`, "master"], { PR_LABELS: labels });

  beforeEach(() => git("switch", "--quiet", "-c", "feat/a"));

  it.each([
    [400, 0, false],
    [401, 0, true],
    [600, 0, true],
    [601, 1, false],
  ])("%i lines: exit code %i, warning %s", (lines, status, warns) => {
    write("src/new.ts", lines - 100);
    write("tests/new.test.ts", 100);
    commitAll();
    const result = size();
    expect(result.status).toBe(status);
    expect(result.output).toContain(`${lines} hand-written changed lines`);
    expect(result.output.includes("::warning")).toBe(warns);
    expect(result.output.includes("::error")).toBe(status === 1);
  });

  it("counts removed lines in a file that stays", () => {
    write("src/old.ts", 100);
    commitAll();
    expect(size().output).toContain("600 hand-written changed lines");
  });

  it("does not count documents, generated files, deleted files or renames", () => {
    for (const file of ["docs/plan.md", "README.md", "pnpm-lock.yaml", "openapi/openapi.json", "drizzle/0002_boards.sql"])
      write(file, 1000);
    git("mv", "src/old.ts", "src/renamed.ts");
    commitAll();
    expect(size()).toMatchObject({ status: 0, output: expect.stringContaining("0 hand-written changed lines") });

    git("rm", "--quiet", "src/renamed.ts");
    commitAll();
    expect(size().output).toContain(" 0 hand-written changed lines");
  });

  it("does not count what others merged into the base branch", () => {
    write("src/new.ts", 10);
    commitAll();
    git("switch", "--quiet", "master");
    write("src/theirs.ts", 900);
    commitAll();
    git("switch", "--quiet", "feat/a");
    expect(size().output).toContain(" 10 hand-written changed lines");
  });

  it("only warns about a large pull request with the large-pr label", () => {
    write("src/new.ts", 601);
    commitAll();
    expect(size('["bug","large-pr"]')).toMatchObject({ status: 0, output: expect.stringContaining("::warning") });
    expect(size('["not-large-pr"]').status).toBe(1);
  });

  it("fails when the base branch does not exist", () => {
    expect(run("bash", [`${root}/scripts/pr-size.sh`, "missing"]).status).not.toBe(0);
  });
});

describe("pr-risk", () => {
  const risk = () => run("bash", [`${root}/scripts/pr-risk.sh`, "master"]);

  beforeEach(() => git("switch", "--quiet", "-c", "feat/a"));

  it.each([
    "src/server/auth/session.ts",
    "src/server/teams/service.ts",
    "src/server/a-new-folder/service.ts",
    "src/server/users/openapi.ts",
    "src/app/api/v1/docs/route.ts",
    "src/app/api/v1/new/route.ts",
    "src/app/login/page.tsx",
    "src/app/(app)/sign-out-button.tsx",
    "src/app/(app)/session-refresh.tsx",
    "src/app/(app)/export/route.ts",
    "src/app/(app)/boards/[id]/page.tsx",
    "src/app/(app)/layout.tsx",
    "src/app/(app)/reports/page.ts",
    "src/app/(app)/reports/template.tsx",
    "src/lib/board-backgrounds.ts",
    "src/lib/board-permissions.ts",
    "public/help.html",
    "public/sw.js",
    "tests/integration/page-guards.test.ts",
    "tests/integration/setup.ts",
    "tests/integration/helpers/users.ts",
    "tests/integration/removed-admin.test.ts",
    "tests/unit/permissions/permissions.test.ts",
    "src/lib/typed.tsx",
    "src/worker/index.ts",
    "drizzle/0003_new.sql",
    ".github/workflows/ci.yml",
    ".dockerignore",
    ".env.production.example",
    "package.json",
    "pnpm-lock.yaml",
    "a-new-file.ts",
  ])("names %s", (file) => {
    write(file, 1);
    write("src/components/ui.tsx", 1);
    commitAll();
    expect(risk()).toEqual({ status: 0, output: `${file}\n` });
  });

  it("is quiet about screens, tests and documents", () => {
    for (const file of [
      "README.md",
      "docs/design-guide/board.png",
      "openapi/openapi.json",
      "public/logo.png",
      "src/app/(app)/boards/[id]/list.tsx",
      "src/app/(app)/boards/[id]/use-draft.ts",
      "src/app/globals.css",
      "src/components/ui.tsx",
      "src/lib/board-groups.ts",
      "tests/unit/http/handler.test.ts",
    ])
      write(file, 1);
    commitAll();
    expect(risk()).toEqual({ status: 0, output: "" });
  });

  it.each([
    'import { authClient } from "@/lib/auth-client";',
    'import { env } from "@/lib/env";',
    'import { cookies } from "next/headers";',
    'import { loadBoard } from "./load-board";',
    '  "use server";',
    'import { getBoard } from "../../server/boards/service";',
    'import { listUsers } from "@/server/users/service";',
    'import { db } from "@/db/client";',
    'import { Pool } from "pg";',
    'import "server-only";',
    'import { createAuthClient } from "better-auth/react";',
    'import { startRenewal } from "@/lib/session-renewal";',
    'const auth = await import("@/lib/a-new-helper");',
    "const url = process.env.DATABASE_URL;",
    'await fetch("/api/auth/sign-out", { method: "POST" });',
    'import { start } from "../worker/index";',
    'import { start } from "./../worker/index";',
    'import { LoginForm } from "@/components/../app/login/login-form";',
    "const auth = await import(`@/lib/auth-client`);",
    'const auth = await import(\n  "@/lib/auth-client"\n);',
    'const auth = await import(/* now */ "@/lib/auth-client");',
    'const auth = require("@/lib/auth-client");',
    'import { authClient } from\n  "@/lib/auth-client";',
    'import { authClient } from /* now */ "@/lib/auth-client";',
    'export * from "@/lib/auth-client";',
    "<p dangerouslySetInnerHTML={{ __html: title }} />",
    'box.insertAdjacentHTML("beforeend", title);',
    "box.outerHTML = title;",
    "<iframe srcDoc={title} />",
    "document.write(title);",
    'navigator.sendBeacon("/api/v1/cards", title);',
    "const request = new XMLHttpRequest();",
    '<script src="https://other.example/x.js" />',
    "<iframe src={title} />",
    "new Function(title)();",
    "const socket = new WebSocket(title);",
    "const events = new EventSource(title);",
    "const send = fetch;",
    'await (fetch as any)("/api/v1/cards");',
    "const send = fetch satisfies unknown;",
    'const send = fetch\nsend("/api/v1/cards")',
    'const script = document.createElement("script");',
    "const frame = createElement('iframe');",
    "range.createContextualFragment(text);",
    'await cookieStore.set("a", "b");',
    "new Worker(url);",
    "new SharedWorker(url);",
    'document.createElementNS(ns, "script");',
    "document.createElement(`script`);",
    "<object data={url} />;",
    "<embed src={url} />;",
    "<form action={url} />;",
    "<form onSubmit={() => save()} action={url} />;",
    'document.createElement(ready() ? "a" : "script");',
    "navigator.serviceWorker.register(url);",
    'import type from "@/lib/auth-client";',
    'import type { A } from "./list"; import { b } from "@/lib/auth-client";',
    '// These use import type where they can\nimport { b } from "@/lib/auth-client";',
    '// Not import type { A\nimport { b } from "@/lib/auth-client";',
    '/* now */ import { b } from "@/lib/auth-client"; /* later */',
  ])(
    "names a component with %s, also when another line changes or it is removed",
    (line) => {
      const file = "src/components/people.ts";
      const save = (text: string) => {
        write(file, 1);
        writeFileSync(path.join(repo, file), text);
        commitAll();
      };
      save(`${line}\none\n`);
      expect(risk().output).toBe(`${file}\n`);

      git("branch", "--quiet", "--force", "master", "feat/a");
      save(`${line}\ntwo\n`);
      expect(risk().output).toBe(`${file}\n`);

      save("two\n");
      expect(risk().output).toBe(`${file}\n`);
    },
  );

  it.each(["@/lib/auth-client", "./auth-client", "./env"])("names a helper that starts to import %s", (from) => {
    write("src/lib/focus.ts", 1);
    writeFileSync(path.join(repo, "src/lib/focus.ts"), `import { a } from "${from}";\n`);
    commitAll();
    expect(risk().output).toBe("src/lib/focus.ts\n");
  });

  it.each([
    ["a name that git writes in quotes", 'src/components/q"q.tsx', (file: string) => write(file, 1)],
    ["a link to another file", "src/components/people.ts", (file: string) => symlinkSync("../server/people.ts", file)],
  ])("names a component with %s", (_, file, make) => {
    write("src/components/ui.tsx", 1);
    make(file.includes('"') ? file : path.join(repo, file));
    commitAll();
    expect(risk().output).toContain(file.replace('"', '\\"'));
  });

  it("names a component whose first line is a new import, also when the old file had no last line break", () => {
    const file = "src/components/people.ts";
    write(file, 1);
    writeFileSync(path.join(repo, file), "export default a");
    commitAll();
    git("branch", "--quiet", "--force", "master", "feat/a");
    writeFileSync(path.join(repo, file), 'import "@/lib/auth-client";\nexport default a');
    commitAll();
    expect(risk().output).toBe(`${file}\n`);
  });

  // The script does not look inside what a component imports. It knows these files by their names.
  it("knows every file among our screens that uses the server: call a new one load-*", () => {
    for (const folder of ["src/app/(app)", "src/components"])
      cpSync(path.join(root, folder), path.join(repo, folder), { recursive: true });
    commitAll();
    // Nothing imports Next's own files, such as page and error.
    const known = /\/(page|layout|route|template|error|load-[^/]+|sign-out-button|session-refresh)\.tsx?$/;
    const named = risk().output.trim().split("\n");
    expect(named).toContain("src/app/(app)/page.tsx");
    expect(named.filter((file) => !known.test(file))).toEqual([]);
  });

  it("is quiet about a component that imports only what is listed as safe", () => {
    const file = "src/components/people.tsx";
    write(file, 1);
    writeFileSync(
      path.join(repo, file),
      [
        '"use client";',
        "// While we fetch the list, the process shows nothing.",
        "  // Shown while we wait for the fetch.",
        "{/* Wait for the fetch, not the process. */}",
        'import { useState } from "react";',
        'import type { Metadata } from "next";',
        'import type { CardView } from "./load-card";',
        'import Link from "next/link";',
        'import { useRouter } from "next/navigation";',
        'import { buttonClass } from "@/components/ui";',
        'import { api } from "@/lib/api-client";',
        'import { useAction } from "../../use-action";',
        'import { changeBoard } from "../../change-board";',
        'import { useDraft } from "../../use-draft";',
        'import { List } from "./list";',
      ].join("\n"),
    );
    commitAll();
    expect(risk()).toEqual({ status: 0, output: "" });
  });

  it("names a sensitive file that is deleted or moved to a screen", () => {
    git("switch", "--quiet", "master");
    write("src/server/auth/guards.ts", 20);
    write("src/server/auth/session.ts", 20);
    commitAll();
    git("switch", "--quiet", "-c", "feat/b");
    git("rm", "--quiet", "src/server/auth/guards.ts");
    mkdirSync(path.join(repo, "src/components"), { recursive: true });
    git("mv", "src/server/auth/session.ts", "src/components/session.tsx");
    commitAll();
    expect(risk().output).toBe("src/server/auth/guards.ts\nsrc/server/auth/session.ts\n");
  });

  it("does not name what others merged into the base branch", () => {
    git("switch", "--quiet", "master");
    write("src/server/auth/theirs.ts", 1);
    commitAll();
    git("switch", "--quiet", "feat/a");
    expect(risk()).toEqual({ status: 0, output: "" });
  });

  it("fails when the base branch does not exist", () => {
    expect(run("bash", [`${root}/scripts/pr-risk.sh`, "missing"]).status).not.toBe(0);
  });
});
