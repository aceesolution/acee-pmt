import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import UsersPage from "@/app/(app)/admin/users/page";
import { db } from "@/db/client";
import { invites, user } from "@/db/schema";
import { requireAdmin, requireUser } from "@/server/auth/guards";
import { listPendingInvites } from "@/server/invites/service";
import { listProjects } from "@/server/projects/service";
import { listTeams } from "@/server/teams/service";
import { listUsers } from "@/server/users/service";
import { loginAs } from "./helpers/users";

const request = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({ headers: async () => request.headers }));

// The real functions, watched.
vi.mock("@/server/invites/service", { spy: true });
vi.mock("@/server/projects/service", { spy: true });
vi.mock("@/server/teams/service", { spy: true });
vi.mock("@/server/users/service", { spy: true });

const APP_DIR = path.resolve("src/app");

/** Every page, as its folder inside src/app. */
const pages = readdirSync(APP_DIR, { recursive: true, encoding: "utf8" })
  .filter((file) => /^page\.[jt]sx?$/.test(path.basename(file)))
  .map((file) => path.dirname(file))
  .sort();

/** Pages that anyone may open. Every other page is tested as one that needs a session. */
const PUBLIC_PAGES = ["forgot-password", "invite/[token]", "login", "reset-password"];
const signedInPages = pages.filter((page) => !PUBLIC_PAGES.includes(page));
const adminPages = signedInPages.filter((page) => page.split("/").includes("admin"));

async function openPage(page: string): Promise<unknown> {
  const { default: Page } = await import(path.join(APP_DIR, page, "page"));
  return Page({ params: Promise.resolve({}), searchParams: Promise.resolve({}) });
}

/** What `redirect` throws: the digest holds the target. */
const redirectTo = (path: string) => ({ digest: expect.stringContaining(`;${path};`) });

beforeEach(() => {
  request.headers = new Headers();
});

describe("page guards", () => {
  it("sends a signed-out visitor to the login page", async () => {
    await expect(requireUser()).rejects.toMatchObject(redirectTo("/login"));
    await expect(requireAdmin()).rejects.toMatchObject(redirectTo("/login"));
  });

  it.each(["team_lead", "member", "front_desk"] as const)("sends a %s from admin pages to home", async (role) => {
    const { user, headers } = await loginAs(role);
    request.headers = new Headers(headers);
    await expect(requireUser()).resolves.toMatchObject({ id: user.id, role });
    await expect(requireAdmin()).rejects.toMatchObject(redirectTo("/"));
  });

  it("lets an admin through", async () => {
    const { user, headers } = await loginAs("admin");
    request.headers = new Headers(headers);
    await expect(requireAdmin()).resolves.toMatchObject({ id: user.id });
  });
});

describe("signed-in pages", () => {
  const reads = () => [listUsers, listTeams, listProjects, listPendingInvites];

  beforeEach(() => vi.clearAllMocks());

  it("finds the pages", () => {
    expect(pages).toEqual(expect.arrayContaining([...PUBLIC_PAGES, "(app)"]));
    expect(adminPages).toEqual(expect.arrayContaining(["(app)/admin/users"]));
  });

  it.each(signedInPages)("%s sends a signed-out visitor to login before reading anything", async (page) => {
    await expect(openPage(page)).rejects.toMatchObject(redirectTo("/login"));
    for (const read of reads()) expect(read).not.toHaveBeenCalled();
  });

  it.each(signedInPages)("%s says who it was made for", (page) => {
    // A link does not load the layout again, so the page has to notice that someone else logged in.
    expect(readFileSync(path.join(APP_DIR, page, "page.tsx"), "utf8")).toMatch(/<TypedBy .*user=\{\w+\.id\}/);
  });

  it.each(adminPages)("%s sends a member home before reading anything", async (page) => {
    const { headers } = await loginAs("member");
    request.headers = new Headers(headers);
    vi.clearAllMocks();
    await expect(openPage(page)).rejects.toMatchObject(redirectTo("/"));
    for (const read of reads()) expect(read).not.toHaveBeenCalled();
  });

  it("gives the browser no invite token hash, and shows expiry in the admin's time zone", async () => {
    const { user: admin, headers } = await loginAs("admin");
    request.headers = new Headers(headers);
    await db.update(user).set({ timeZone: "Asia/Kathmandu" }).where(eq(user.id, admin.id));
    await db.insert(invites).values({
      email: "new@test.local",
      role: "front_desk",
      tokenHash: "hash-that-must-stay-on-the-server",
      expiresAt: new Date("2027-01-04T20:30:00Z"),
      invitedBy: admin.id,
    });

    const payload = JSON.stringify(await UsersPage());
    expect(payload).toContain("new@test.local");
    expect(payload).not.toContain("hash-that-must-stay-on-the-server");
    expect(payload).not.toMatch(/tokenHash|invitedBy|"image"|"timeZone"/);
    expect(payload).toContain("5 Jan 2027, 02:15 GMT+5:45");
    expect(payload).toContain(`"currentUserId":"${admin.id}"`);
  });
});
