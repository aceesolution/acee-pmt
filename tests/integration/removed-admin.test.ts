import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { DELETE as deleteInvite } from "@/app/api/v1/invites/[id]/route";
import { PATCH as patchProject } from "@/app/api/v1/projects/[id]/route";
import { POST as postProject } from "@/app/api/v1/projects/route";
import { PATCH as patchTeam } from "@/app/api/v1/teams/[id]/route";
import { POST as postTeam } from "@/app/api/v1/teams/route";
import { db } from "@/db/client";
import { invites, projects, teams, user } from "@/db/schema";
import { updateProject } from "@/server/projects/service";
import { updateUser } from "@/server/users/service";
import { insertTeam, waitForBlocked } from "./helpers/db";
import { call } from "./helpers/http";
import { createUser, loginAs } from "./helpers/users";

vi.mock("@/server/jobs/queue", () => ({ enqueueEmail: vi.fn() }));

type Headers = Record<string, string>;

/** One team, one project and one pending invite. */
async function setup() {
  const admin = await loginAs("admin");
  const team = await insertTeam("Development");
  const [project] = await db.insert(projects).values({ name: "Shop", clientName: "Acme", teamId: team.id }).returning();
  const [invite] = await db
    .insert(invites)
    .values({
      email: "a@x.com",
      role: "front_desk",
      tokenHash: "hash",
      expiresAt: new Date(Date.now() + 60_000),
      invitedBy: admin.user.id,
    })
    .returning();
  return { admin, team, project, invite };
}
type Ids = { team: { id: string }; project: { id: string }; invite: { id: string } };

const stored = async () => [
  await db.select().from(teams),
  await db.select().from(projects),
  await db.select().from(invites),
];

const WRITES: [string, (headers: Headers, ids: Ids) => ReturnType<typeof call>][] = [
  ["creating a team", (headers) => call(postTeam, { method: "POST", headers, body: { name: "Media" } })],
  [
    "renaming a team",
    (headers, { team }) =>
      call(patchTeam, { method: "PATCH", headers, params: { id: team.id }, body: { name: "Media" } }),
  ],
  [
    "creating a project",
    (headers, { team }) =>
      call(postProject, { method: "POST", headers, body: { name: "New", clientName: "Acme", teamId: team.id } }),
  ],
  [
    "editing a project",
    (headers, { project }) =>
      call(patchProject, { method: "PATCH", headers, params: { id: project.id }, body: { name: "New" } }),
  ],
  [
    "revoking an invite",
    (headers, { invite }) => call(deleteInvite, { method: "DELETE", headers, params: { id: invite.id } }),
  ],
];

const LOSSES = [
  ["demoted", { role: "front_desk" as const }],
  ["deactivated", { active: false }],
] as const;

describe.each(WRITES)("%s", (_write, send) => {
  it.each(LOSSES)("is refused when the admin is %s while the request is in flight", async (_label, change) => {
    const { admin, ...ids } = await setup();
    const before = await stored();

    // The request reads its session before this commits, and its write comes after.
    const request = await db.transaction(async (tx) => {
      await tx.update(user).set(change).where(eq(user.id, admin.user.id));
      const response = send(admin.headers, ids);
      await waitForBlocked(1);
      return { response };
    });

    expect((await request.response).status).toBe(403);
    expect(await stored()).toEqual(before);
  });
});

it("does not deadlock when a project gets an admin as default assignee during a user change", async () => {
  const { project } = await setup();
  // updateUser locks the admins in this order: the assignee first, then the one who edits the project.
  const [assignee, editor] = [await createUser({ role: "admin" }), await createUser({ role: "admin" })].sort((a, b) =>
    a.id < b.id ? -1 : 1,
  );
  const target = await createUser({ role: "front_desk" });

  const requests = await db.transaction(async (tx) => {
    await tx.select().from(projects).where(eq(projects.id, project.id)).for("update");
    const edit = updateProject(editor, project.id, { defaultAssigneeId: assignee.id });
    await waitForBlocked(1);
    const change = updateUser(assignee, target.id, { name: "Renamed" });
    await waitForBlocked(2);
    return { edit, change };
  });

  await expect(requests.edit).resolves.toMatchObject({ defaultAssigneeId: assignee.id });
  await expect(requests.change).resolves.toMatchObject({ name: "Renamed" });
});
