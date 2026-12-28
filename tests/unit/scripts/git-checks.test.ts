import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
