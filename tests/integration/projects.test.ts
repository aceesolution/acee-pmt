import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { PATCH } from "@/app/api/v1/projects/[id]/route";
import { GET, POST } from "@/app/api/v1/projects/route";
import { db } from "@/db/client";
import { projects, user } from "@/db/schema";
import { updateProject } from "@/server/projects/service";
import { updateUser } from "@/server/users/service";
import { insertTeam, waitForBlocked } from "./helpers/db";
import { call } from "./helpers/http";
import { createUser, loginAs } from "./helpers/users";

const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";

type Headers = Record<string, string>;

const create = (headers: Headers, body: unknown) => call(POST, { method: "POST", headers, body });
const update = (headers: Headers, id: string, body: unknown) =>
  call(PATCH, { method: "PATCH", headers, params: { id }, body });

const storedProjects = () => db.select().from(projects);
const readProject = async (id: string) => (await db.select().from(projects).where(eq(projects.id, id)))[0];

/** A project written straight to the database, so that it needs no admin. */
async function insertProject(
  teamId: string,
  defaultAssigneeId: string | null = null,
  names = { name: "Original", clientName: "Original client" },
) {
  const [project] = await db.insert(projects).values({ ...names, teamId, defaultAssigneeId }).returning();
  return project;
}

async function setup() {
  const admin = await loginAs("admin");
  const team = await insertTeam("Development");
  const dev = await createUser({ role: "member", teamId: team.id, name: "Dev" });
  return { admin, team, dev };
}

describe("projects API", () => {
  it("lets an admin create a project with a default assignee", async () => {
    const { admin, team, dev } = await setup();
    const res = await call(POST, {
      method: "POST",
      headers: admin.headers,
      body: { name: "Shop app", clientName: "Acme", teamId: team.id, defaultAssigneeId: dev.id },
    });
    expect(res.status).toBe(201);
    expect(res.body.project).toMatchObject({
      name: "Shop app",
      clientName: "Acme",
      teamId: team.id,
      defaultAssigneeId: dev.id,
      archivedAt: null,
    });
  });

  it("forbids non-admins from creating projects but lets them list", async () => {
    const { team } = await setup();
    const member = await loginAs("member", { teamId: team.id });
    const create = await call(POST, {
      method: "POST",
      headers: member.headers,
      body: { name: "X", clientName: "Y", teamId: team.id },
    });
    expect(create.status).toBe(403);
    expect((await call(GET, { headers: member.headers })).status).toBe(200);
  });

  it("rejects an unknown team or an inactive default assignee", async () => {
    const { admin, team, dev } = await setup();
    const badTeam = await call(POST, {
      method: "POST",
      headers: admin.headers,
      body: { name: "X", clientName: "Y", teamId: "00000000-0000-4000-8000-000000000000" },
    });
    expect(badTeam.status).toBe(422);

    await updateUser({ ...admin.user, teamId: null }, dev.id, { active: false });
    const inactive = await call(POST, {
      method: "POST",
      headers: admin.headers,
      body: { name: "X", clientName: "Y", teamId: team.id, defaultAssigneeId: dev.id },
    });
    expect(inactive.status).toBe(422);
  });

  it("archives a project and hides it from the default list", async () => {
    const { admin, team } = await setup();
    const created = await call(POST, {
      method: "POST",
      headers: admin.headers,
      body: { name: "Old site", clientName: "Beta", teamId: team.id },
    });
    const id = created.body.project.id;

    const archived = await call(PATCH, { method: "PATCH", headers: admin.headers, params: { id }, body: { archived: true } });
    expect(archived.body.project.archivedAt).not.toBeNull();

    const visible = await call(GET, { headers: admin.headers });
    expect(visible.body.projects).toHaveLength(0);

    const all = await call(GET, { path: "/api/v1/projects?includeArchived=true", headers: admin.headers });
    expect(all.body.projects).toHaveLength(1);

    const restored = await call(PATCH, { method: "PATCH", headers: admin.headers, params: { id }, body: { archived: false } });
    expect(restored.body.project.archivedAt).toBeNull();
  });

  it("returns 404 when updating an unknown project", async () => {
    const { admin } = await setup();
    const res = await call(PATCH, {
      method: "PATCH",
      headers: admin.headers,
      params: { id: "00000000-0000-4000-8000-000000000000" },
      body: { name: "X" },
    });
    expect(res.status).toBe(404);
  });
});

describe("projects API access", () => {
  it.each(["GET", "POST", "PATCH"])("requires a session", async (method) => {
    const res =
      method === "GET"
        ? await call(GET)
        : method === "POST"
          ? await create({}, { name: "X" })
          : await update({}, UNKNOWN_ID, { name: "X" });
    expect(res.status).toBe(401);
  });

  it.each(["team_lead", "member", "front_desk"] as const)("forbids a %s from changing projects", async (role) => {
    const { team } = await setup();
    const actor = await loginAs(role, { teamId: team.id });
    const project = await insertProject(team.id);
    const before = await readProject(project.id);

    expect((await update(actor.headers, project.id, { name: "X" })).status).toBe(403);
    expect((await update(actor.headers, project.id, { archived: true })).status).toBe(403);
    expect(await readProject(project.id)).toEqual(before);
  });
});

describe("updating a project", () => {
  it("returns 422 for a project id that is not a UUID", async () => {
    const { admin } = await setup();
    const res = await update(admin.headers, "not-a-uuid", { name: "X" });
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toMatchObject([{ path: "id" }]);
  });

  it.each([
    ["an empty body", {}],
    ["a body with only fields it does not take", { id: UNKNOWN_ID }],
  ])("rejects %s with 422", async (_label, body) => {
    const { admin, team } = await setup();
    const project = await insertProject(team.id);
    expect((await update(admin.headers, project.id, body)).status).toBe(422);
  });

  it("leaves the other fields unchanged", async () => {
    const { admin, team, dev } = await setup();
    const { id } = await insertProject(team.id, dev.id);
    const before = await readProject(id);
    const res = await update(admin.headers, id, { name: "Renamed" });
    expect(res.status).toBe(200);
    expect(await readProject(id)).toEqual({ ...before, name: "Renamed", updatedAt: expect.any(Date) });
  });

  it("moves a project to another team", async () => {
    const { admin, team } = await setup();
    const other = await insertTeam("Media");
    const project = await insertProject(team.id);
    const res = await update(admin.headers, project.id, { teamId: other.id });
    expect(res.status).toBe(200);
    expect(res.body.project.teamId).toBe(other.id);
  });

  it("rejects an unknown teamId on update with 422", async () => {
    const { admin, team } = await setup();
    const project = await insertProject(team.id);
    const res = await update(admin.headers, project.id, { teamId: UNKNOWN_ID });
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toEqual([{ path: "teamId", message: "Team not found" }]);
    expect((await readProject(project.id)).teamId).toBe(team.id);
  });

  it.each([
    ["a text archived flag", "true"],
    ["a null archived flag", null],
  ])("rejects %s with 422", async (_label, archived) => {
    const { admin, team } = await setup();
    const project = await insertProject(team.id);
    expect((await update(admin.headers, project.id, { archived })).status).toBe(422);
    expect((await readProject(project.id)).archivedAt).toBeNull();
  });
});

describe("project team rules", () => {
  it("rejects a create without a teamId with 422", async () => {
    const { admin } = await setup();
    const res = await create(admin.headers, { name: "X", clientName: "Y" });
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toMatchObject([{ path: "teamId" }]);
  });

  it("rejects a null teamId with 422 on create and update", async () => {
    const { admin, team } = await setup();
    const created = await create(admin.headers, { name: "X", clientName: "Y", teamId: null });
    expect(created.status).toBe(422);
    expect(created.body.error.details.issues).toMatchObject([{ path: "teamId" }]);
    expect(await storedProjects()).toEqual([]);

    const project = await insertProject(team.id);
    const updated = await update(admin.headers, project.id, { teamId: null });
    expect(updated.status).toBe(422);
    expect(updated.body.error.details.issues).toMatchObject([{ path: "teamId" }]);
    expect((await readProject(project.id)).teamId).toBe(team.id);
  });

  it("rejects a teamId that is not a UUID with 422", async () => {
    const { admin } = await setup();
    const res = await create(admin.headers, { name: "X", clientName: "Y", teamId: "dev" });
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toMatchObject([{ path: "teamId" }]);
  });
});

describe("default assignee rules", () => {
  const INACTIVE = [{ path: "defaultAssigneeId", message: "Default assignee must be an active user" }];

  it("accepts an active user from another team or none", async () => {
    const { admin, team } = await setup();
    const other = await insertTeam("Media");
    const outsider = await createUser({ role: "member", teamId: other.id });
    const teamless = await createUser({ role: "front_desk" });

    const created = await create(admin.headers, {
      name: "X",
      clientName: "Y",
      teamId: team.id,
      defaultAssigneeId: outsider.id,
    });
    expect(created.status).toBe(201);
    const updated = await update(admin.headers, created.body.project.id, { defaultAssigneeId: teamless.id });
    expect(updated.status).toBe(200);
    expect(updated.body.project.defaultAssigneeId).toBe(teamless.id);
  });

  it("stores null when the default assignee is left out, and keeps it on update", async () => {
    const { admin, team, dev } = await setup();
    const created = await create(admin.headers, { name: "X", clientName: "Y", teamId: team.id });
    expect(created.status).toBe(201);
    expect(created.body.project.defaultAssigneeId).toBeNull();

    const id = created.body.project.id;
    await update(admin.headers, id, { defaultAssigneeId: dev.id });
    await update(admin.headers, id, { name: "Renamed" });
    expect((await readProject(id)).defaultAssigneeId).toBe(dev.id);
  });

  it("lets an admin clear the default assignee", async () => {
    const { admin, team, dev } = await setup();
    const project = await insertProject(team.id, dev.id);
    const res = await update(admin.headers, project.id, { defaultAssigneeId: null });
    expect(res.status).toBe(200);
    expect((await readProject(project.id)).defaultAssigneeId).toBeNull();
  });

  it("can still rename and archive a project whose assignee was deactivated", async () => {
    const { admin, team, dev } = await setup();
    const project = await insertProject(team.id, dev.id);
    await updateUser(admin.user, dev.id, { active: false });

    const renamed = await update(admin.headers, project.id, { name: "Renamed" });
    expect(renamed.status).toBe(200);
    const archived = await update(admin.headers, project.id, { archived: true });
    expect(archived.status).toBe(200);
    expect(await readProject(project.id)).toMatchObject({ name: "Renamed", defaultAssigneeId: dev.id });
  });

  it("rejects a deactivated user as the new default assignee", async () => {
    const { admin, team, dev } = await setup();
    const project = await insertProject(team.id, dev.id);
    await updateUser(admin.user, dev.id, { active: false });

    const res = await update(admin.headers, project.id, { defaultAssigneeId: dev.id });
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toEqual(INACTIVE);
  });

  it("rejects an unknown default assignee with 422", async () => {
    const { admin, team, dev } = await setup();
    const body = { name: "X", clientName: "Y", teamId: team.id, defaultAssigneeId: UNKNOWN_ID };
    const created = await create(admin.headers, body);
    expect(created.status).toBe(422);
    expect(created.body.error.details.issues).toEqual(INACTIVE);
    expect(await storedProjects()).toEqual([]);

    const project = await insertProject(team.id, dev.id);
    const updated = await update(admin.headers, project.id, { defaultAssigneeId: UNKNOWN_ID });
    expect(updated.status).toBe(422);
    expect(updated.body.error.details.issues).toEqual(INACTIVE);
    expect((await readProject(project.id)).defaultAssigneeId).toBe(dev.id);
  });

  it("rejects a default assignee that is not a UUID with 422", async () => {
    const { admin, team } = await setup();
    const res = await create(admin.headers, { name: "X", clientName: "Y", teamId: team.id, defaultAssigneeId: "dev" });
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toMatchObject([{ path: "defaultAssigneeId" }]);
  });
});

describe("archive dates", () => {
  const LONG_AGO = new Date("2020-01-02T03:04:05.000Z");

  async function archivedLongAgo() {
    const { admin, team } = await setup();
    const project = await insertProject(team.id);
    await db.update(projects).set({ archivedAt: LONG_AGO }).where(eq(projects.id, project.id));
    return { admin, id: project.id };
  }

  it("keeps the first archive date when archived again", async () => {
    const { admin, id } = await archivedLongAgo();
    const res = await update(admin.headers, id, { archived: true });
    expect(res.status).toBe(200);
    expect(res.body.project.archivedAt).toBe(LONG_AGO.toISOString());
    expect((await readProject(id)).archivedAt).toEqual(LONG_AGO);
  });

  it("sets a new date when archived again after a restore", async () => {
    const { admin, id } = await archivedLongAgo();
    await update(admin.headers, id, { archived: false });
    const res = await update(admin.headers, id, { archived: true });
    expect(new Date(res.body.project.archivedAt).getTime()).toBeGreaterThan(LONG_AGO.getTime());
  });

  it("gives simultaneous archive requests one date", async () => {
    const { admin, team } = await setup();
    const project = await insertProject(team.id);
    const archive = () => updateProject(admin.user, project.id, { archived: true });

    // Holding the row lock keeps both requests in flight together. The pause gives them different
    // clock readings, so two requests that each write their own date cannot agree by chance.
    const requests = await db.transaction(async (tx) => {
      await tx.select().from(projects).where(eq(projects.id, project.id)).for("update");
      const first = archive();
      await new Promise((resolve) => setTimeout(resolve, 20));
      const second = archive();
      await waitForBlocked(2);
      return [first, second];
    });

    const results = await Promise.all(requests);
    const stored = (await readProject(project.id)).archivedAt;
    expect(stored).not.toBeNull();
    expect(results.map((r) => r.archivedAt)).toEqual([stored, stored]);
  });
});

describe("GET /api/v1/projects", () => {
  it("sorts the list by client name, then project name", async () => {
    const { admin, team } = await setup();
    for (const [clientName, name] of [
      ["Beta", "Alpha site"],
      ["Acme", "Web"],
      ["Acme", "App"],
    ]) {
      await insertProject(team.id, null, { name, clientName });
    }

    const res = await call(GET, { path: "/api/v1/projects?includeArchived=false", headers: admin.headers });

    expect(res.body.projects.map((p: { clientName: string; name: string }) => [p.clientName, p.name])).toEqual([
      ["Acme", "App"],
      ["Acme", "Web"],
      ["Beta", "Alpha site"],
    ]);
  });

  it("sorts without regard to case, and equal names always the same way", async () => {
    const { admin, team } = await setup();
    const add = (clientName: string, name: string) => insertProject(team.id, null, { name, clientName });
    await add("beta", "site");
    await add("Émile", "site");
    await add("Acme", "web");
    await add("acme", "App");
    const same = [];
    for (let i = 0; i < 6; i++) same.push(await add("Acme", i % 2 ? "Blog" : "blog"));

    const { body } = await call(GET, { headers: admin.headers });

    const listed = body.projects as { id: string; clientName: string; name: string }[];
    const label = (p: { clientName: string; name: string }) => `${p.clientName} ${p.name}`;
    expect(label(listed[0])).toBe("acme App");
    expect(listed.slice(1, 7).map((p) => p.id)).toEqual(same.map((p) => p.id).sort());
    expect(listed.slice(7).map(label)).toEqual(["Acme web", "beta site", "Émile site"]);
  });

  it("returns both active and archived projects with includeArchived=true", async () => {
    const { admin, team } = await setup();
    const active = await insertProject(team.id);
    const archived = await insertProject(team.id);
    await db.update(projects).set({ archivedAt: new Date() }).where(eq(projects.id, archived.id));

    const all = await call(GET, { path: "/api/v1/projects?includeArchived=true", headers: admin.headers });
    const ids = all.body.projects.map((p: { id: string }) => p.id);
    expect(ids).toHaveLength(2);
    expect(ids).toEqual(expect.arrayContaining([active.id, archived.id]));

    const visible = await call(GET, { headers: admin.headers });
    expect(visible.body.projects.map((p: { id: string }) => p.id)).toEqual([active.id]);
  });

  it("rejects an includeArchived value other than true or false", async () => {
    const { admin } = await setup();
    const res = await call(GET, { path: "/api/v1/projects?includeArchived=yes", headers: admin.headers });
    expect(res.status).toBe(422);
  });
});

describe.each([
  ["name", "POST"],
  ["name", "PATCH"],
  ["clientName", "POST"],
  ["clientName", "PATCH"],
] as const)("project name rules for %s on %s", (field, method) => {
  /** Sends `value` for `field`, on a new project or on one whose fields start with "Original". */
  async function send(value: unknown) {
    const { admin, team } = await setup();
    if (method === "POST") {
      // `undefined` leaves the key out of the JSON, which is the "missing" case.
      return create(admin.headers, { name: "Shop", clientName: "Acme", teamId: team.id, [field]: value });
    }
    const project = await insertProject(team.id);
    return update(admin.headers, project.id, { [field]: value });
  }

  const storedValues = async () => (await storedProjects()).map((p) => p[field]);
  const unchanged = () => (method === "POST" ? [] : [field === "name" ? "Original" : "Original client"]);

  it.each([
    ["a plain name", "Shop app", "Shop app"],
    ["surrounding spaces, stored trimmed", "  Acme  ", "Acme"],
    ["100 characters", "a".repeat(100), "a".repeat(100)],
    ["100 characters inside spaces", `  ${"a".repeat(100)}  `, "a".repeat(100)],
    ["punctuation", "R&D / Web", "R&D / Web"],
    ["Nepali text", "पसल", "पसल"],
    ["a zero-width joiner", "क्\u200dष", "क्\u200dष"],
  ])("accepts %s", async (_label, value, stored) => {
    const res = await send(value);
    expect(res.status).toBe(method === "POST" ? 201 : 200);
    expect(res.body.project[field]).toBe(stored);
    expect(await storedValues()).toEqual([stored]);
  });

  const required = "Enter a name";
  const tooLong = "Use 100 characters or fewer";
  const control = "Remove line breaks, tabs and other control characters";
  const noLetter = "Include at least one letter or number";

  // A PATCH without the field leaves it unchanged, so "missing" is a rule of POST only.
  const missing = method === "POST" ? [["a missing name", undefined, required] as const] : [];

  it.each([
    ...missing,
    ["a null name", null, required],
    ["a numeric name", 5, required],
    ["an empty name", "", required],
    ["a blank name", "   ", required],
    ["101 characters", "a".repeat(101), tooLong],
    ["a NUL inside the name", "Ac\u0000me", control],
    ["a newline inside the name", "Ac\nme", control],
    ["a tab inside the name", "Ac\tme", control],
    ["a line separator inside the name", "Ac\u2028me", control],
    ["a paragraph separator inside the name", "Ac\u2029me", control],
    ["a right-to-left override inside the name", "Ac\u202eme", control],
    ["a bidi isolate inside the name", "Ac\u2066me", control],
    ["a right-to-left mark inside the name", "Ac\u200fme", control],
    ["punctuation only", "---", noLetter],
    ["a zero-width space only", "\u200b", noLetter],
  ] as const)("rejects %s with 422", async (_label, value, message) => {
    const res = await send(value);
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toEqual([{ path: field, message }]);
    expect(await storedValues()).toEqual(unchanged());
  });
});

it("deleting a user leaves their projects without a default assignee", async () => {
  const { team, dev } = await setup();
  const project = await insertProject(team.id, dev.id);

  await db.delete(user).where(eq(user.id, dev.id));

  expect(await readProject(project.id)).toMatchObject({ teamId: team.id, defaultAssigneeId: null });
});
