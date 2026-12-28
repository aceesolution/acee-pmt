import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { GET as getMe, PATCH as patchMe } from "@/app/api/v1/me/route";
import { PATCH as patchUser } from "@/app/api/v1/users/[id]/route";
import { GET as listUsers } from "@/app/api/v1/users/route";
import { db } from "@/db/client";
import { session, teams, user } from "@/db/schema";
import { createTeam } from "@/server/teams/service";
import { updateUser } from "@/server/users/service";
import { readUser } from "./helpers/auth-http";
import { call } from "./helpers/http";
import { createUser, loginAs } from "./helpers/users";

const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";
const NEEDS_TEAM = [{ path: "teamId", message: "Team leads and members need a team" }];

type Headers = Record<string, string>;

const patch = (headers: Headers, id: string, body: unknown) =>
  call(patchUser, { method: "PATCH", headers, params: { id }, body });
const updateOwn = (headers: Headers, body: unknown) => call(patchMe, { method: "PATCH", headers, body });

const sessionCount = async (userId: string) =>
  (await db.select().from(session).where(eq(session.userId, userId))).length;

describe("GET /api/v1/me", () => {
  it("returns the signed-in user via cookie or bearer token", async () => {
    const { user, headers, token } = await loginAs("front_desk", { name: "Gita" });
    const viaCookie = await call(getMe, { headers });
    expect(viaCookie.body.user).toMatchObject({ id: user.id, name: "Gita", role: "front_desk" });

    const viaBearer = await call(getMe, { headers: { authorization: `Bearer ${token}` } });
    expect(viaBearer.body.user.id).toBe(user.id);
  });

  it("requires a session", async () => {
    expect((await call(getMe)).status).toBe(401);
  });
});

describe("PATCH /api/v1/me", () => {
  it("updates own name and time zone, and rejects an unknown time zone", async () => {
    const { headers } = await loginAs("member");
    const ok = await updateOwn(headers, { name: "Hari", timeZone: "Asia/Kolkata" });
    expect(ok.body.user).toMatchObject({ name: "Hari", timeZone: "Asia/Kolkata" });

    const bad = await updateOwn(headers, { timeZone: "Mars/Olympus" });
    expect(bad.status).toBe(422);
  });

  // Intl reports "Asia/Katmandu" for "Asia/Kathmandu", so this also shows the value is not rewritten.
  it.each(["UTC", "Asia/Kathmandu"])("stores the time zone %s as sent", async (timeZone) => {
    const me = await loginAs("member");
    const res = await updateOwn(me.headers, { timeZone });
    expect(res.status).toBe(200);
    expect(res.body.user.timeZone).toBe(timeZone);
    expect((await readUser(me.user.id)).timeZone).toBe(timeZone);
  });

  it.each([
    ["an unknown name", "Mars/Olympus"],
    ["an empty string", ""],
    ["a positive offset", "+05:45"],
    ["a negative offset", "-08:00"],
    ["an offset without a colon", "+0545"],
    ["an hour-only offset", "+05"],
    ["an offset with a minus sign", "\u221205:00"],
  ])("rejects %s as a time zone", async (_label, timeZone) => {
    const me = await loginAs("member");
    const res = await updateOwn(me.headers, { timeZone });
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toEqual([{ path: "timeZone", message: "Unknown time zone" }]);
    expect((await readUser(me.user.id)).timeZone).toBeNull();
  });

  it.each([
    ["a null time zone", null],
    ["a numeric time zone", 5],
  ])("rejects %s with 422", async (_label, timeZone) => {
    const me = await loginAs("member");
    await updateOwn(me.headers, { timeZone: "UTC" });
    const res = await updateOwn(me.headers, { timeZone });
    expect(res.status).toBe(422);
    expect((await readUser(me.user.id)).timeZone).toBe("UTC");
  });

  it("changes only the name when role, team, active and email are sent with it", async () => {
    const me = await loginAs("member");
    const team = await createTeam("Development");
    const before = await readUser(me.user.id);

    const res = await updateOwn(me.headers, {
      name: "Hari",
      role: "admin",
      teamId: team.id,
      active: false,
      email: "other@example.com",
    });

    expect(res.status).toBe(200);
    const after = await readUser(me.user.id);
    expect(after).toEqual({ ...before, name: "Hari", updatedAt: after.updatedAt });
  });

  it.each([
    ["an empty body", {}],
    ["a body with only fields it does not take", { role: "admin" }],
  ])("rejects %s with 422", async (_label, body) => {
    const me = await loginAs("member");
    const res = await updateOwn(me.headers, body);
    expect(res.status).toBe(422);
    expect((await readUser(me.user.id)).role).toBe("member");
  });

  it("requires a session", async () => {
    expect((await updateOwn({}, { name: "Hari" })).status).toBe(401);
  });
});

describe.each(["PATCH /users/[id]", "PATCH /me"] as const)("user name rules on %s", (route) => {
  /** Renames a user called "Original" who is a member without a team. */
  async function send(name: unknown) {
    if (route === "PATCH /me") {
      const me = await loginAs("member", { name: "Original" });
      return { id: me.user.id, res: await updateOwn(me.headers, { name }) };
    }
    const admin = await loginAs("admin");
    const target = await createUser({ name: "Original" });
    return { id: target.id, res: await patch(admin.headers, target.id, { name }) };
  }

  it.each([
    ["a plain name", "Sita Rai", "Sita Rai"],
    ["surrounding spaces, stored trimmed", "  Sita  ", "Sita"],
    ["80 characters", "a".repeat(80), "a".repeat(80)],
    ["80 characters inside spaces", `  ${"a".repeat(80)}  `, "a".repeat(80)],
    ["Nepali text", "सीता", "सीता"],
    ["a zero-width joiner", "क्\u200dष", "क्\u200dष"],
  ])("accepts %s", async (_label, name, stored) => {
    const { id, res } = await send(name);
    expect(res.status).toBe(200);
    expect(res.body.user.name).toBe(stored);
    expect((await readUser(id)).name).toBe(stored);
  });

  const required = "Enter a name";
  const tooLong = "Use 80 characters or fewer";
  const control = "Remove line breaks, tabs and other control characters";
  const noLetter = "Include at least one letter or number";

  it.each([
    ["a null name", null, required],
    ["a numeric name", 5, required],
    ["an empty name", "", required],
    ["a blank name", "   ", required],
    ["81 characters", "a".repeat(81), tooLong],
    ["a NUL inside the name", "Si\u0000ta", control],
    ["a newline inside the name", "Si\nta", control],
    ["a tab inside the name", "Si\tta", control],
    ["a line separator inside the name", "Si\u2028ta", control],
    ["a paragraph separator inside the name", "Si\u2029ta", control],
    ["a right-to-left override inside the name", "Si\u202eta", control],
    ["a bidi isolate inside the name", "Si\u2066ta", control],
    ["a right-to-left mark inside the name", "Si\u200fta", control],
    ["punctuation only", "---", noLetter],
    ["a zero-width space only", "\u200b", noLetter],
  ])("rejects %s with 422", async (_label, name, message) => {
    const { id, res } = await send(name);
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toEqual([{ path: "name", message }]);
    expect((await readUser(id)).name).toBe("Original");
  });
});

describe("GET /api/v1/users", () => {
  it("lists active users for any staff member; inactive ones only for admins", async () => {
    const admin = await loginAs("admin");
    const member = await loginAs("member");
    const inactive = await createUser({ name: "Gone" });
    await patch(admin.headers, inactive.id, { active: false });

    const asMember = await call(listUsers, { headers: member.headers });
    expect(asMember.body.users.map((u: { id: string }) => u.id)).not.toContain(inactive.id);

    const forbidden = await call(listUsers, { path: "/api/v1/users?includeInactive=true", headers: member.headers });
    expect(forbidden.status).toBe(403);

    const asAdmin = await call(listUsers, { path: "/api/v1/users?includeInactive=true", headers: admin.headers });
    expect(asAdmin.body.users.map((u: { id: string }) => u.id)).toContain(inactive.id);
  });

  it("returns only the public fields, ordered by name", async () => {
    const me = await loginAs("front_desk", { name: "Bina" });
    await createUser({ name: "Anil" });

    const res = await call(listUsers, { path: "/api/v1/users?includeInactive=false", headers: me.headers });

    expect(res.body.users.map((u: { name: string }) => u.name)).toEqual(["Anil", "Bina"]);
    expect(Object.keys(res.body.users[0]).sort()).toEqual(
      ["active", "email", "id", "image", "name", "role", "teamId", "timeZone"],
    );
  });

  it("sorts names without regard to case, and equal names always the same way", async () => {
    const me = await loginAs("member", { name: "zoe" });
    const same = [];
    for (let i = 0; i < 6; i++) same.push(await createUser({ name: i % 2 ? "Asha" : "asha" }));
    await createUser({ name: "Émile" });
    await createUser({ name: "Bina" });

    const res = await call(listUsers, { headers: me.headers });

    const listed = res.body.users as { id: string; name: string }[];
    expect(listed.slice(0, 6).map((u) => u.id)).toEqual(same.map((u) => u.id).sort());
    expect(listed.slice(6).map((u) => u.name)).toEqual(["Bina", "Émile", "zoe"]);
  });

  it("rejects an includeInactive value other than true or false", async () => {
    const admin = await loginAs("admin");
    const res = await call(listUsers, { path: "/api/v1/users?includeInactive=yes", headers: admin.headers });
    expect(res.status).toBe(422);
  });

  it("requires a session", async () => {
    expect((await call(listUsers)).status).toBe(401);
  });
});

describe("PATCH /api/v1/users/[id]", () => {
  it("lets an admin change role and team", async () => {
    const admin = await loginAs("admin");
    const team = await createTeam("Development");
    const target = await createUser({ role: "front_desk" });

    const res = await patch(admin.headers, target.id, { role: "team_lead", teamId: team.id });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ role: "team_lead", teamId: team.id });
  });

  it("lets an admin change the role of a user who already has a team", async () => {
    const admin = await loginAs("admin");
    const team = await createTeam("Development");
    const target = await createUser({ teamId: team.id });

    const res = await patch(admin.headers, target.id, { role: "team_lead" });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ role: "team_lead", teamId: team.id });
  });

  it("lets an admin clear the team while moving a user to a role without one", async () => {
    const admin = await loginAs("admin");
    const team = await createTeam("Development");
    const target = await createUser({ teamId: team.id });

    const res = await patch(admin.headers, target.id, { role: "front_desk", teamId: null });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ role: "front_desk", teamId: null });
  });

  it.each(["member", "team_lead"] as const)("requires a team when the role becomes %s", async (role) => {
    const admin = await loginAs("admin");
    const target = await createUser({ role: "front_desk" });
    const res = await patch(admin.headers, target.id, { role });
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toEqual(NEEDS_TEAM);
    expect((await readUser(target.id)).role).toBe("front_desk");
  });

  it("refuses to clear a member's team", async () => {
    const admin = await loginAs("admin");
    const team = await createTeam("Development");
    const target = await createUser({ teamId: team.id });
    const res = await patch(admin.headers, target.id, { teamId: null });
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toEqual(NEEDS_TEAM);
    expect((await readUser(target.id)).teamId).toBe(team.id);
  });

  it("deactivates, reactivates and renames a member who has no team", async () => {
    const admin = await loginAs("admin");
    const target = await createUser();

    for (const body of [{ active: false }, { active: true }, { name: "Renamed" }]) {
      const res = await patch(admin.headers, target.id, body);
      expect(res.status).toBe(200);
      expect(res.body.user).toMatchObject(body);
    }
  });

  it.each([
    ["an unknown teamId", UNKNOWN_ID],
    ["a teamId that is not a UUID", "media"],
  ])("rejects %s with 422", async (_label, teamId) => {
    const admin = await loginAs("admin");
    const target = await createUser();
    const res = await patch(admin.headers, target.id, { teamId });
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toEqual([expect.objectContaining({ path: "teamId" })]);
    expect(await db.select().from(teams)).toEqual([]);
    expect((await readUser(target.id)).teamId).toBeNull();
  });

  it.each([
    ["an unknown role", "role", { role: "owner" }],
    ["a null role", "role", { role: null }],
    ["a text active flag", "active", { active: "false" }],
    ["a null active flag", "active", { active: null }],
  ])("rejects %s with 422", async (_label, path, body) => {
    const admin = await loginAs("admin");
    const target = await createUser();
    const res = await patch(admin.headers, target.id, body);
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toEqual([expect.objectContaining({ path })]);
    expect(await readUser(target.id)).toMatchObject({ role: "member", active: true });
  });

  it.each([
    ["an empty body", {}],
    ["a body with only fields it does not take", { email: "other@example.com" }],
  ])("rejects %s with 422", async (_label, body) => {
    const admin = await loginAs("admin");
    const target = await createUser();
    expect((await patch(admin.headers, target.id, body)).status).toBe(422);
  });

  it("returns 404 for an unknown user id", async () => {
    const admin = await loginAs("admin");
    expect((await patch(admin.headers, UNKNOWN_ID, { name: "X" })).status).toBe(404);
  });

  it("returns 422 for a user id that is not a UUID", async () => {
    const admin = await loginAs("admin");
    expect((await patch(admin.headers, "not-a-uuid", { name: "X" })).status).toBe(422);
  });

  it("requires a session", async () => {
    const target = await createUser();
    expect((await patch({}, target.id, { active: false })).status).toBe(401);
    expect((await readUser(target.id)).active).toBe(true);
  });

  it.each(["team_lead", "member", "front_desk"] as const)("forbids a %s from changing users", async (role) => {
    const actor = await loginAs(role);
    const target = await createUser();

    expect((await patch(actor.headers, target.id, { name: "X" })).status).toBe(403);
    expect((await patch(actor.headers, target.id, { role: "admin" })).status).toBe(403);
    expect((await patch(actor.headers, actor.user.id, { role: "admin" })).status).toBe(403);

    expect(await readUser(target.id)).toMatchObject({ name: "Test User", role: "member" });
    expect((await readUser(actor.user.id)).role).toBe(role);
  });

  // UUIDs match in either case in PostgreSQL, so the self and last-admin checks must too.
  describe.each([
    ["as stored", (id: string) => id],
    ["in upper case", (id: string) => id.toUpperCase()],
  ])("on the admin's own id %s", (_label, spell) => {
    it.each([
      ["deactivate themselves", { active: false }],
      ["change their own role", { role: "front_desk" }],
    ])("does not let an admin %s", async (_action, body) => {
      // The only admin, so getting past the self check would leave none.
      const admin = await loginAs("admin");
      const res = await patch(admin.headers, spell(admin.user.id), body);
      expect(res.status).toBe(422);
      expect(await readUser(admin.user.id)).toMatchObject({ role: "admin", active: true });
    });
  });

  it("lets an admin rename themselves and resend their own role", async () => {
    const admin = await loginAs("admin");
    const res = await patch(admin.headers, admin.user.id, { name: "Boss", role: "admin", active: true });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ name: "Boss", role: "admin" });
  });
});

describe("sessions on activation changes", () => {
  it("deactivating a user ends their sessions", async () => {
    const admin = await loginAs("admin");
    const target = await loginAs("member");
    await patch(admin.headers, target.user.id, { active: false });

    expect((await call(getMe, { headers: target.headers })).status).toBe(401);
    expect(await sessionCount(target.user.id)).toBe(0);
  });

  it("reactivating a user does not bring back an old session", async () => {
    const admin = await loginAs("admin");
    const target = await loginAs("member");
    // Deactivate directly, so that the old session row survives until the reactivation.
    await db.update(user).set({ active: false }).where(eq(user.id, target.user.id));

    await patch(admin.headers, target.user.id, { active: true });

    expect((await call(getMe, { headers: target.headers })).status).toBe(401);
  });

  it("keeps sessions when the active flag does not change", async () => {
    const admin = await loginAs("admin");
    const target = await loginAs("member");
    await patch(admin.headers, target.user.id, { name: "Renamed", active: true });

    expect((await call(getMe, { headers: target.headers })).status).toBe(200);
  });
});

describe("updateUser last-admin guard", () => {
  it("allows demoting an admin while another stays", async () => {
    const remaining = await createUser({ role: "admin" });
    const other = await createUser({ role: "admin" });
    const actor = { id: remaining.id, role: "admin" as const, teamId: null };

    await expect(updateUser(actor, other.id, { role: "front_desk" })).resolves.toMatchObject({ role: "front_desk" });
  });

  // Through the API the actor is an active admin who cannot demote themselves, so one always remains.
  // Only a caller that passes an out-of-date role for that admin can reach the guard.
  it("refuses to demote the last active admin, whatever role the caller passes for them", async () => {
    const only = await createUser({ role: "admin" });
    const stale = { id: only.id, role: "front_desk" as const, teamId: null };

    await expect(updateUser(stale, only.id, { role: "front_desk" })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await readUser(only.id)).toMatchObject({ role: "admin", active: true });
  });

  it.each([
    ["demoting", { role: "front_desk" as const }],
    ["deactivating", { active: false }],
  ])("lets only one of two admins %s each other at the same moment succeed", async (_label, change) => {
    const first = await createUser({ role: "admin" });
    const second = await createUser({ role: "admin" });
    const actorFor = (id: string) => ({ id, role: "admin" as const, teamId: null });

    // A race can pass once by luck.
    for (let attempt = 0; attempt < 10; attempt++) {
      await db.update(user).set({ role: "admin", active: true });

      const results = await Promise.allSettled([
        updateUser(actorFor(first.id), second.id, change),
        updateUser(actorFor(second.id), first.id, change),
      ]);

      expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
      expect(results.find((r) => r.status === "rejected")).toMatchObject({ reason: { code: "FORBIDDEN" } });
      const rows = await db.select().from(user);
      expect(rows.filter((u) => u.role === "admin" && u.active)).toHaveLength(1);
    }
  });
});

describe("an admin who is removed while their request is in flight", () => {
  /** A PATCH whose headers have arrived, so the session is read, but whose body is held back. */
  function heldBackPatch(headers: Headers, id: string, body: unknown) {
    let send!: () => void;
    const released = new Promise<void>((resolve) => (send = resolve));
    let bodyWanted!: () => void;
    const sessionRead = new Promise<void>((resolve) => (bodyWanted = resolve));
    // With no buffer, nothing is pulled until the handler reads the body.
    const stream = new ReadableStream(
      {
        async pull(controller) {
          bodyWanted();
          await released;
          controller.enqueue(new TextEncoder().encode(JSON.stringify(body)));
          controller.close();
        },
      },
      { highWaterMark: 0 },
    );
    const init = { method: "PATCH", headers: { "content-type": "application/json", ...headers }, body: stream };
    const req = new Request("http://localhost:3000/", { ...init, duplex: "half" } as RequestInit);
    const response = patchUser(req, { params: Promise.resolve({ id }) });
    return { sessionRead, send, response };
  }

  it.each([
    ["restore their own role", "self", { role: "front_desk" as const }, { role: "admin" }],
    ["reactivate themselves", "self", { active: false }, { active: true }],
    ["promote someone else after being demoted", "other", { role: "front_desk" as const }, { role: "admin" }],
    ["promote someone else after being deactivated", "other", { active: false }, { role: "admin" }],
  ])("does not let them %s", async (_label, target, removal, attempt) => {
    const attacker = await loginAs("admin");
    const remover = await createUser({ role: "admin" });
    const accomplice = await createUser({ role: "front_desk" });
    const targetId = target === "self" ? attacker.user.id : accomplice.id;
    const request = heldBackPatch(attacker.headers, targetId, attempt);
    await request.sessionRead;

    await updateUser(remover, attacker.user.id, removal);
    const before = [await readUser(attacker.user.id), await readUser(accomplice.id)];
    request.send();

    expect((await request.response).status).toBe(403);
    expect([await readUser(attacker.user.id), await readUser(accomplice.id)]).toEqual(before);
  });
});
