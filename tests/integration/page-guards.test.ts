import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ProjectsPage from "@/app/(app)/admin/projects/page";
import TeamsPage from "@/app/(app)/admin/teams/page";
import UsersPage from "@/app/(app)/admin/users/page";
import HomePage from "@/app/(app)/page";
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
  const adminPages = { users: UsersPage, teams: TeamsPage, projects: ProjectsPage };
  const reads = () => [listUsers, listTeams, listProjects, listPendingInvites];

  beforeEach(() => vi.clearAllMocks());

  it.each(Object.entries({ home: HomePage, ...adminPages }))(
    "%s sends a signed-out visitor to login before reading anything",
    async (_name, Page) => {
      await expect(Page()).rejects.toMatchObject(redirectTo("/login"));
      for (const read of reads()) expect(read).not.toHaveBeenCalled();
    },
  );

  it.each(Object.entries(adminPages))("%s sends a member home before reading anything", async (_name, Page) => {
    const { headers } = await loginAs("member");
    request.headers = new Headers(headers);
    vi.clearAllMocks();
    await expect(Page()).rejects.toMatchObject(redirectTo("/"));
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
