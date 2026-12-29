import { eq, sql } from "drizzle-orm";
import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/db/client";
import { account, invites, session, user } from "@/db/schema";
import type { Role } from "@/lib/roles";
import type { EmailMessage } from "@/server/email/templates";
import { inviteSchema } from "@/server/invites/schemas";
import { hashInviteToken } from "@/server/invites/token";
import { updateUser } from "@/server/users/service";
import { insertTeam, waitForBlocked } from "./helpers/db";
import { call } from "./helpers/http";
import { createUser, loginAs, signIn } from "./helpers/users";

vi.mock("@/server/jobs/queue", () => ({ enqueueEmail: vi.fn() }));
const { enqueueEmail } = await import("@/server/jobs/queue");
const { GET, POST } = await import("@/app/api/v1/invites/route");
const { DELETE } = await import("@/app/api/v1/invites/[id]/route");
const { POST: ACCEPT } = await import("@/app/api/v1/invites/accept/route");
const { acceptLimiter } = await import("@/server/invites/accept-limiter");
const { GET: getMe } = await import("@/app/api/v1/me/route");

const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";
const PASSWORD = "a-strong-password";

type Headers = Record<string, string>;

const invite = (headers: Headers, body: unknown) => call(POST, { method: "POST", headers, body });
const list = (headers: Headers) => call(GET, { headers });
const revoke = (headers: Headers, id: string) => call(DELETE, { method: "DELETE", headers, params: { id } });
const accept = (body: unknown, headers: Headers = {}) => call(ACCEPT, { method: "POST", headers, body });
const acceptWith = (token: string, extra: Record<string, unknown> = {}) =>
  accept({ token, name: "A", password: PASSWORD, ...extra });

const storedInvites = () => db.select().from(invites);
const usersWithEmail = (email: string) => db.select().from(user).where(eq(user.email, email));
const accountsOf = (userId: string) => db.select().from(account).where(eq(account.userId, userId));

function queuedEmails(): EmailMessage[] {
  return vi.mocked(enqueueEmail).mock.calls.map(([message]) => message);
}

function tokenIn(message: EmailMessage | undefined): string {
  const token = message?.text.match(/\/invite\/([A-Za-z0-9_-]+)/)?.[1];
  if (!token) throw new Error(`no invite link in: ${message?.text}`);
  return token;
}

const lastInviteToken = () => tokenIn(queuedEmails().at(-1));

/** An admin and one invite they have sent. */
async function pendingInvite(overrides: { email?: string; role?: Role; teamId?: string | null } = {}) {
  const admin = await loginAs("admin");
  const body = { email: "a@x.com", role: "front_desk", ...overrides };
  const created = await invite(admin.headers, body);
  expect(created.status).toBe(201);
  return { admin, body, id: created.body.invite.id as string, token: lastInviteToken() };
}

const expire = (id: string) =>
  db.update(invites).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(invites.id, id));

beforeEach(() => {
  vi.mocked(enqueueEmail).mockReset();
  acceptLimiter.reset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("invites API", () => {
  it("admin invites a member, who accepts and can log in with the right role and team", async () => {
    const admin = await loginAs("admin", { name: "Boss" });
    const team = await insertTeam("Development");

    const created = await invite(admin.headers, { email: "New.Dev@Example.com", role: "member", teamId: team.id });
    expect(created.status).toBe(201);
    expect(created.body.invite).toMatchObject({ email: "new.dev@example.com", role: "member", teamId: team.id });
    expect(JSON.stringify(created.body)).not.toMatch(/token/i);

    const [message] = queuedEmails();
    expect(message.to).toBe("new.dev@example.com");
    expect(message.text).toContain("Boss");
    expect(message.text).toContain("http://localhost:3000/invite/");

    const accepted = await accept({ token: lastInviteToken(), name: "New Dev", password: PASSWORD });
    expect(accepted.status).toBe(201);
    expect(accepted.body.user).toEqual({ id: expect.any(String), email: "new.dev@example.com", name: "New Dev" });

    const session = await signIn("new.dev@example.com", PASSWORD);
    const me = await call(getMe, { headers: { cookie: session.cookie } });
    expect(me.body.user).toMatchObject({ role: "member", teamId: team.id });
  });

  it("lists pending invites for admins", async () => {
    const { admin } = await pendingInvite();
    const res = await list(admin.headers);
    expect(res.status).toBe(200);
    expect(res.body.invites).toHaveLength(1);
    expect(res.body.invites[0]).toMatchObject({ email: "a@x.com", expired: false });
  });

  it("lists pending invites, newest first", async () => {
    const { admin } = await pendingInvite({ email: "first@x.com" });
    await invite(admin.headers, { email: "second@x.com", role: "front_desk" });
    const res = await list(admin.headers);
    expect(res.body.invites.map((i: { email: string }) => i.email)).toEqual(["second@x.com", "first@x.com"]);
  });

  it("does not list accepted invites", async () => {
    const { admin, token } = await pendingInvite();
    expect((await acceptWith(token)).status).toBe(201);
    expect((await list(admin.headers)).body.invites).toEqual([]);
  });

  it("stores only the token hash, with an expiry 7 days ahead", async () => {
    const before = Date.now();
    const { token } = await pendingInvite();
    const [row] = await storedInvites();
    expect(row.tokenHash).toBe(hashInviteToken(token));
    expect(JSON.stringify(row)).not.toContain(token);
    const week = 7 * 24 * 60 * 60 * 1000;
    expect(row.expiresAt.getTime()).toBeGreaterThanOrEqual(before + week);
    expect(row.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + week);
  });

  it("re-inviting replaces the old invite so its link stops working", async () => {
    const { admin, body, token } = await pendingInvite();
    expect((await invite(admin.headers, body)).status).toBe(201);
    expect((await acceptWith(token)).status).toBe(404);
    expect(await storedInvites()).toHaveLength(1);
    expect((await acceptWith(lastInviteToken())).status).toBe(201);
  });

  it("an invite link works only once", async () => {
    const { token } = await pendingInvite();
    expect((await acceptWith(token)).status).toBe(201);
    expect((await acceptWith(token)).status).toBe(404);
  });
});

describe("invites API access", () => {
  it.each(["GET", "POST", "DELETE"])("requires a session", async (method) => {
    const { id } = await pendingInvite();
    const res =
      method === "GET"
        ? await list({})
        : method === "POST"
          ? await invite({}, { email: "b@x.com", role: "front_desk" })
          : await revoke({}, id);
    expect(res.status).toBe(401);
    expect((await storedInvites()).map((i) => i.id)).toEqual([id]);
  });

  it.each(["team_lead", "member", "front_desk"] as const)("forbids a %s from managing invites", async (role) => {
    const { id } = await pendingInvite();
    const actor = await loginAs(role);
    const before = await storedInvites();
    vi.mocked(enqueueEmail).mockClear();

    expect((await list(actor.headers)).status).toBe(403);
    expect((await invite(actor.headers, { email: "b@x.com", role: "front_desk" })).status).toBe(403);
    expect((await invite(actor.headers, { email: "a@x.com", role: "admin" })).status).toBe(403);
    expect((await revoke(actor.headers, id)).status).toBe(403);
    expect(await storedInvites()).toEqual(before);
    expect(queuedEmails()).toEqual([]);
  });
});

describe("invite rules", () => {
  /** A 64-character local part and labels of at most 63, `length` characters in all. */
  const emailOfLength = (length: number) =>
    `${"a".repeat(64)}@${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(length - 197)}.com`;

  async function send(body: Record<string, unknown>) {
    const admin = await loginAs("admin");
    return invite(admin.headers, { email: "a@x.com", role: "front_desk", ...body });
  }

  async function expectRejected(res: Awaited<ReturnType<typeof send>>, path: string) {
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toMatchObject([{ path }]);
    expect(await storedInvites()).toEqual([]);
    expect(queuedEmails()).toEqual([]);
  }

  it("accepts an email of 254 characters", async () => {
    const email = emailOfLength(254);
    expect(email).toHaveLength(254);
    expect((await send({ email })).status).toBe(201);
  });

  // `undefined` leaves the key out of the JSON, which is the "missing" case.
  it.each([
    ["a missing email", "email", undefined],
    ["a null email", "email", null],
    ["an email without a domain", "email", "sita"],
    ["an email with surrounding spaces", "email", " a@x.com "],
    ["an email of 255 characters", "email", emailOfLength(255)],
    ["an unknown role", "role", "owner"],
    ["a null role", "role", null],
    ["a missing role", "role", undefined],
    ["a teamId that is not a UUID", "teamId", "dev"],
    ["an unknown teamId", "teamId", UNKNOWN_ID],
  ])("rejects %s with 422", async (_label, path, value) => {
    await expectRejected(await send({ [path]: value }), path);
  });

  it.each(["team_lead", "member"] as const)("rejects a %s without a team with 422", async (role) => {
    await expectRejected(await send({ role, teamId: null }), "teamId");
    await expectRejected(await send({ role }), "teamId");
  });

  it.each(["admin", "front_desk"] as const)("accepts the role %s with or without a team", async (role) => {
    const admin = await loginAs("admin");
    const team = await insertTeam("Development");
    const without = await invite(admin.headers, { email: "a@x.com", role, teamId: null });
    expect(without.status).toBe(201);
    expect(without.body.invite.teamId).toBeNull();
    const within = await invite(admin.headers, { email: "b@x.com", role, teamId: team.id });
    expect(within.status).toBe(201);
    expect(within.body.invite.teamId).toBe(team.id);
  });

  it("refuses to invite an email that already has an account", async () => {
    const existing = await createUser({ email: "taken@x.com" });
    const res = await send({ email: existing.email });
    expect(res.status).toBe(409);
    expect(await storedInvites()).toEqual([]);
  });

  it.each(["an active", "a deactivated"])("refuses an email that differs only in case from %s account", async (state) => {
    const admin = await loginAs("admin");
    const existing = await createUser({ email: "taken@x.com", role: "front_desk" });
    if (state === "a deactivated") await updateUser(admin.user, existing.id, { active: false });

    const res = await invite(admin.headers, { email: "Taken@X.com", role: "front_desk" });
    expect(res.status).toBe(409);
    expect(await storedInvites()).toEqual([]);
  });
});

describe("expired and revoked invites", () => {
  it("rejects an expired invite", async () => {
    const { id, token } = await pendingInvite();
    await expire(id);
    expect((await acceptWith(token)).status).toBe(404);
    expect(await usersWithEmail("a@x.com")).toEqual([]);
  });

  it("lists an expired invite as expired", async () => {
    const { admin, id } = await pendingInvite();
    await expire(id);
    expect((await list(admin.headers)).body.invites).toMatchObject([{ id, expired: true }]);
  });

  it("lets an expired invite be replaced", async () => {
    const { admin, body, id } = await pendingInvite();
    await expire(id);
    expect((await invite(admin.headers, body)).status).toBe(201);
    expect((await list(admin.headers)).body.invites).toMatchObject([{ expired: false }]);
    expect((await acceptWith(lastInviteToken())).status).toBe(201);
  });

  it("lets an expired invite be revoked", async () => {
    const { admin, id } = await pendingInvite();
    await expire(id);
    expect((await revoke(admin.headers, id)).status).toBe(204);
    expect(await storedInvites()).toEqual([]);
  });

  it("revoking an invite stops its link working", async () => {
    const { admin, id, token } = await pendingInvite();
    expect((await revoke(admin.headers, id)).status).toBe(204);
    expect((await acceptWith(token)).status).toBe(404);
  });

  it("returns 404 when revoking an unknown invite", async () => {
    const { admin } = await pendingInvite();
    expect((await revoke(admin.headers, UNKNOWN_ID)).status).toBe(404);
    expect(await storedInvites()).toHaveLength(1);
  });

  it("returns 404 when revoking an accepted invite", async () => {
    const { admin, id, token } = await pendingInvite();
    await acceptWith(token);
    expect((await revoke(admin.headers, id)).status).toBe(404);
    expect(await storedInvites()).toHaveLength(1);
  });

  it("returns 404 when revoking a revoked invite", async () => {
    const { admin, id } = await pendingInvite();
    await revoke(admin.headers, id);
    expect((await revoke(admin.headers, id)).status).toBe(404);
  });

  it("returns 422 for an invite id that is not a UUID", async () => {
    const { admin } = await pendingInvite();
    const res = await revoke(admin.headers, "not-a-uuid");
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toMatchObject([{ path: "id" }]);
  });
});

describe("accept field rules", () => {
  async function expectRejected(field: string, value: unknown) {
    const { token } = await pendingInvite();
    const res = await acceptWith(token, { [field]: value });
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toMatchObject([{ path: field }]);
    expect(await usersWithEmail("a@x.com")).toEqual([]);
    expect((await storedInvites())[0].acceptedAt).toBeNull();
  }

  it.each([
    ["a missing token", undefined],
    ["a numeric token", 5],
    ["a token of 19 characters", "x".repeat(19)],
    ["a token of 201 characters", "x".repeat(201)],
  ])("rejects %s with 422", async (_label, value) => {
    await expectRejected("token", value);
  });

  it.each([20, 200])("looks up a token of %i characters", async (length) => {
    expect((await acceptWith("x".repeat(length))).status).toBe(404);
  });

  it.each([
    ["a missing password", undefined],
    ["a numeric password", 1234567890],
    ["a password of 9 characters", "p".repeat(9)],
    ["a password of 129 characters", "p".repeat(129)],
  ])("rejects %s with 422", async (_label, value) => {
    await expectRejected("password", value);
  });

  it.each([10, 128])("accepts a password of %i characters", async (length) => {
    const { token } = await pendingInvite();
    const password = "p".repeat(length);
    expect((await acceptWith(token, { password })).status).toBe(201);
    await expect(signIn("a@x.com", password)).resolves.toBeDefined();
  });

  describe("accept name rules", () => {
    it.each([
      ["80 characters", "a".repeat(80), "a".repeat(80)],
      ["surrounding spaces, stored trimmed", "  Sita  ", "Sita"],
      ["Nepali text", "सीता", "सीता"],
      ["a zero-width joiner", "क्\u200dष", "क्\u200dष"],
    ])("accepts %s", async (_label, name, stored) => {
      const { token } = await pendingInvite();
      const res = await acceptWith(token, { name });
      expect(res.status).toBe(201);
      expect(res.body.user.name).toBe(stored);
      expect((await usersWithEmail("a@x.com"))[0].name).toBe(stored);
    });

    it.each([
      ["a missing name", undefined],
      ["a null name", null],
      ["a numeric name", 5],
      ["an empty name", ""],
      ["a blank name", "   "],
      ["81 characters", "a".repeat(81)],
      ["a NUL inside the name", "Si\u0000ta"],
      ["a newline inside the name", "Si\nta"],
      ["a tab inside the name", "Si\tta"],
      ["a line separator inside the name", "Si\u2028ta"],
      ["a paragraph separator inside the name", "Si\u2029ta"],
      ["a right-to-left override inside the name", "Si\u202eta"],
      ["a bidi isolate inside the name", "Si\u2066ta"],
      ["a right-to-left mark inside the name", "Si\u200fta"],
      ["punctuation only", "---"],
      ["a zero-width space only", "\u200b"],
    ])("rejects %s with 422", async (_label, name) => {
      await expectRejected("name", name);
    });
  });

  it("takes role, team and email from the invite, not the request", async () => {
    const team = await insertTeam("Development");
    const other = await insertTeam("Media");
    const { token } = await pendingInvite({ role: "member", teamId: team.id });
    const res = await acceptWith(token, { role: "admin", teamId: other.id, email: "evil@x.com", active: false });
    expect(res.status).toBe(201);
    expect(await usersWithEmail("evil@x.com")).toEqual([]);
    expect(await usersWithEmail("a@x.com")).toMatchObject([{ role: "member", teamId: team.id, active: true }]);
  });

  it("rate-limits invite acceptance by IP", async () => {
    const body = { token: "x".repeat(43), name: "A", password: PASSWORD };
    const headers = { "x-forwarded-for": "9.9.9.9" };
    for (let i = 0; i < 60; i++) {
      expect((await accept(body, headers)).status).toBe(404);
    }
    expect((await accept(body, headers)).status).toBe(429);
    expect((await accept(body, { "x-forwarded-for": "8.8.8.8" })).status).toBe(404);
  });

  it("allows new accepts from the address 15 minutes after the first ones", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const attempt = () =>
      accept({ token: "x".repeat(43), name: "A", password: PASSWORD }, { "x-forwarded-for": "9.9.9.9" });
    for (let i = 0; i < 60; i++) await attempt();

    vi.advanceTimersByTime(15 * 60 * 1000 - 1000);
    expect((await attempt()).status).toBe(429);
    vi.advanceTimersByTime(1000);
    expect((await attempt()).status).toBe(404);
  });

  it("does not count invalid or oversized requests towards the accept limit", async () => {
    const body = { token: "x".repeat(43), name: "A", password: PASSWORD };
    const headers = { "x-forwarded-for": "9.9.9.9" };
    for (let i = 0; i < 61; i++) {
      expect((await accept({ ...body, password: "short" }, headers)).status).toBe(422);
      expect((await accept({ ...body, name: "A".repeat(64 * 1024) }, headers)).status).toBe(413);
    }
    expect((await accept(body, headers)).status).toBe(404);
  });
});

describe("an account that already exists at acceptance", () => {
  it("refuses with 409 and changes nothing when the account appeared after the invite", async () => {
    const team = await insertTeam("Development");
    const other = await insertTeam("Media");
    const { token } = await pendingInvite({ role: "admin", teamId: team.id });
    const existing = await createUser({ email: "a@x.com", role: "member", teamId: other.id });
    const before = { users: await usersWithEmail("a@x.com"), accounts: await accountsOf(existing.id) };

    const res = await acceptWith(token);
    expect(res.status).toBe(409);
    expect({ users: await usersWithEmail("a@x.com"), accounts: await accountsOf(existing.id) }).toEqual(before);
    expect((await storedInvites())[0].acceptedAt).toBeNull();
  });

  it("gives 409 when the account appears while the invite is being accepted", async () => {
    const { token } = await pendingInvite();

    // The uncommitted row is invisible to the accept's lookup, but its insert has to wait for it.
    const request = await db.transaction(async (tx) => {
      await tx.insert(user).values({ name: "Other", email: "a@x.com", role: "member" });
      const pending = acceptWith(token);
      await waitForBlocked(1);
      return { pending };
    });

    expect((await request.pending).status).toBe(409);
    const rows = await usersWithEmail("a@x.com");
    expect(rows).toMatchObject([{ name: "Other", role: "member" }]);
    expect(await accountsOf(rows[0].id)).toEqual([]);
    expect((await storedInvites())[0].acceptedAt).toBeNull();
  });
});

describe("simultaneous requests", () => {
  it("gives one 201 and one 404 for two simultaneous accepts of a token", async () => {
    const { id, token } = await pendingInvite();

    // Holding the row lock keeps both requests in flight together.
    const requests = await db.transaction(async (tx) => {
      await tx.select().from(invites).where(eq(invites.id, id)).for("update");
      const pending = [acceptWith(token), acceptWith(token)];
      await waitForBlocked(2);
      return { pending };
    });

    const results = await Promise.all(requests.pending);
    expect(results.map((r) => r.status).sort()).toEqual([201, 404]);
    const rows = await usersWithEmail("a@x.com");
    expect(rows).toHaveLength(1);
    expect(await accountsOf(rows[0].id)).toHaveLength(1);
  });

  /** One invite was stored and emailed; the other request was refused and sent nothing. */
  async function expectOneWinner(results: { status: number; body: { invite?: { id: string } } }[]) {
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const rows = await storedInvites();
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(results.find((r) => r.status === 201)?.body.invite?.id);
    expect(queuedEmails().map((m) => hashInviteToken(tokenIn(m)))).toEqual([rows[0].tokenHash]);
  }

  it("keeps one pending invite when two requests replace it at the same moment", async () => {
    const { admin, body, id } = await pendingInvite();
    vi.mocked(enqueueEmail).mockClear();

    const requests = await db.transaction(async (tx) => {
      await tx.select().from(invites).where(eq(invites.id, id)).for("update");
      const pending = [invite(admin.headers, body), invite(admin.headers, body)];
      await waitForBlocked(2);
      return { pending };
    });

    await expectOneWinner(await Promise.all(requests.pending));
  });

  it("keeps one pending invite when two first invites arrive at the same moment", async () => {
    const admin = await loginAs("admin");
    const body = { email: "a@x.com", role: "front_desk" };
    const rollback = new Error("rollback");
    let pending: ReturnType<typeof invite>[] = [];

    // An uncommitted invite for the same email holds both inserts back until it is rolled back.
    await expect(
      db.transaction(async (tx) => {
        await tx.insert(invites).values({
          email: body.email,
          role: "front_desk",
          tokenHash: "holder",
          expiresAt: new Date(Date.now() + 60_000),
          invitedBy: admin.user.id,
        });
        pending = [invite(admin.headers, body), invite(admin.headers, body)];
        await waitForBlocked(2);
        throw rollback;
      }),
    ).rejects.toBe(rollback);

    await expectOneWinner(await Promise.all(pending));
  });
});

describe("inviting an email again", () => {
  it("gives 409 when the earlier invite is accepted while the new one is being sent", async () => {
    const { admin, id, token } = await pendingInvite({ role: "admin" });
    vi.mocked(enqueueEmail).mockClear();
    const rollback = new Error("rollback");
    let accepting!: ReturnType<typeof accept>;
    let inviting!: ReturnType<typeof invite>;

    // An uncommitted user with the same email stops the accept after it has claimed the invite.
    // The new invite has found no account by then, and waits for that claim.
    await expect(
      db.transaction(async (tx) => {
        await tx.insert(user).values({ name: "Holder", email: "a@x.com" });
        accepting = acceptWith(token);
        await waitForBlocked(1);
        inviting = invite(admin.headers, { email: "a@x.com", role: "front_desk" });
        await waitForBlocked(2);
        throw rollback;
      }),
    ).rejects.toBe(rollback);

    expect((await accepting).status).toBe(201);
    expect((await inviting).status).toBe(409);
    expect(await storedInvites()).toMatchObject([{ id, role: "admin", acceptedAt: expect.any(Date) }]);
    expect(queuedEmails()).toEqual([]);
  });

  it("keeps the record of an accepted invite", async () => {
    const { admin, body, id, token } = await pendingInvite();
    await acceptWith(token);
    // The app cannot delete users; this is the only way to make the email free again.
    await db.delete(user).where(eq(user.email, "a@x.com"));

    expect((await invite(admin.headers, body)).status).toBe(201);

    const rows = await storedInvites();
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.id === id)?.acceptedAt).toBeInstanceOf(Date);
  });
});

describe("a failed accept", () => {
  it("leaves the invite usable after a 422", async () => {
    const { token } = await pendingInvite();
    expect((await acceptWith(token, { password: "short" })).status).toBe(422);
    expect((await acceptWith(token)).status).toBe(201);
  });

  it("leaves the invite usable after a 404", async () => {
    const { token } = await pendingInvite();
    expect((await acceptWith("x".repeat(43))).status).toBe(404);
    expect((await acceptWith(token)).status).toBe(201);
  });

  it("leaves the invite usable after a 409", async () => {
    const { token } = await pendingInvite();
    const existing = await createUser({ email: "a@x.com" });
    expect((await acceptWith(token)).status).toBe(409);
    await db.delete(user).where(eq(user.id, existing.id));
    expect((await acceptWith(token)).status).toBe(201);
  });
});

describe("invite secrets", () => {
  const CONSOLE = ["log", "info", "warn", "error", "debug"] as const;

  /** Captures everything written to the console, formatted as it would be printed. */
  function captureLogs() {
    const spies = CONSOLE.map((method) => vi.spyOn(console, method).mockImplementation(() => {}));
    return () => spies.flatMap((spy) => spy.mock.calls.map((args) => inspect(args, { depth: 10 }))).join("\n");
  }

  /** Makes every insert into `table` fail inside the database while `run` is running. */
  async function whileInsertsFail(table: "invites" | "accounts", run: () => Promise<void>) {
    await db.execute(sql`create function test_reject_insert() returns trigger language plpgsql
      as $$ begin raise exception 'rejected by test'; end $$`);
    try {
      await db.execute(
        sql.raw(`create trigger test_reject_insert before insert on ${table}
          for each row execute function test_reject_insert()`),
      );
      await run();
    } finally {
      await db.execute(sql`drop function test_reject_insert() cascade`);
    }
  }

  it("returns exactly the invite fields", async () => {
    const admin = await loginAs("admin");
    const created = await invite(admin.headers, { email: "a@x.com", role: "front_desk" });
    const listed = await list(admin.headers);
    const fields = Object.keys(inviteSchema.shape).sort();
    expect(Object.keys(created.body)).toEqual(["invite"]);
    expect(Object.keys(created.body.invite).sort()).toEqual(fields);
    expect(Object.keys(listed.body.invites[0]).sort()).toEqual(fields);
  });

  it("keeps secrets out of responses and logs", async () => {
    const logs = captureLogs();
    const admin = await loginAs("admin");
    const body = { email: "a@x.com", role: "front_desk" };
    const responses = [await invite(admin.headers, body)];
    const token = lastInviteToken();
    responses.push(
      await list(admin.headers),
      await acceptWith(token, { name: "" }),
      await acceptWith(token),
      await acceptWith(token),
      await invite(admin.headers, body),
    );
    expect(responses.map((r) => r.status)).toEqual([201, 200, 422, 201, 404, 409]);

    const written = JSON.stringify(responses.map((r) => r.body)) + logs();
    for (const secret of [token, hashInviteToken(token), "/invite/", PASSWORD]) {
      expect(written).not.toContain(secret);
    }
  });

  it("logs a database error while inviting without the query values", async () => {
    const admin = await loginAs("admin");
    const logs = captureLogs();
    await whileInsertsFail("invites", async () => {
      const res = await invite(admin.headers, { email: "a@x.com", role: "front_desk" });
      expect(res.status).toBe(500);
      expect(JSON.stringify(res.body)).not.toContain("a@x.com");
    });
    expect(logs()).toContain("rejected by test");
    expect(logs()).not.toContain("a@x.com");
    expect(logs()).not.toMatch(/[0-9a-f]{64}/);
  });

  it("logs a database error while accepting without the query values", async () => {
    const { token } = await pendingInvite();
    const logs = captureLogs();
    // The failing insert is the one that carries the password hash.
    await whileInsertsFail("accounts", async () => {
      expect((await acceptWith(token)).status).toBe(500);
    });
    expect(logs()).toContain("rejected by test");
    // Drizzle's message would bring the parameters with it: the address, the name, the hash.
    expect(logs()).not.toContain("Failed query");
    expect(logs()).not.toContain("params:");
    expect(logs()).not.toContain("a@x.com");
    expect(logs()).not.toMatch(/[0-9a-f]{32}:/);
    expect(logs()).not.toContain(PASSWORD);
    expect(logs()).not.toMatch(/[0-9a-f]{64}/);
  });

  it("leaves the invite usable after a 500", async () => {
    const { token } = await pendingInvite();
    captureLogs();
    await whileInsertsFail("accounts", async () => {
      expect((await acceptWith(token)).status).toBe(500);
    });
    expect(await usersWithEmail("a@x.com")).toEqual([]);
    expect((await acceptWith(token)).status).toBe(201);
  });

  it("logs a queue failure without the invite link", async () => {
    const admin = await loginAs("admin");
    const logs = captureLogs();
    let token = "";
    vi.mocked(enqueueEmail).mockImplementationOnce(async (message) => {
      token = tokenIn(message);
      // A pg error keeps the failing row, here the whole email, in `detail`.
      throw Object.assign(new Error("queue down"), { detail: message.text });
    });

    const res = await invite(admin.headers, { email: "a@x.com", role: "front_desk" });
    expect(res.status).toBe(500);
    expect(logs()).toContain("queue down");
    expect(logs()).not.toContain(token);
    expect(JSON.stringify(res.body)).not.toContain(token);
  });
});

describe("invites of an admin who stops being an active admin", () => {
  /** An admin who sends invites, and another one who changes their account. */
  async function twoAdmins() {
    const sender = await loginAs("admin", { name: "Sender" });
    const other = await loginAs("admin", { name: "Other" });
    return { sender, other };
  }

  async function sendInvite(headers: Headers, email: string) {
    const res = await invite(headers, { email, role: "admin" });
    expect(res.status).toBe(201);
    return { id: res.body.invite.id as string, token: lastInviteToken() };
  }

  const storedEmails = async () => (await storedInvites()).map((i) => i.email).sort();

  const LOSSES = [
    ["deactivating", { active: false }],
    ["demoting", { role: "front_desk" as const }],
  ] as const;

  it.each(LOSSES)("deletes their pending and expired invites on %s them", async (_label, change) => {
    const { sender, other } = await twoAdmins();
    const pending = await sendInvite(sender.headers, "pending@x.com");
    const expired = await sendInvite(sender.headers, "expired@x.com");
    await expire(expired.id);

    await updateUser(other.user, sender.user.id, change);

    expect(await storedInvites()).toEqual([]);
    expect((await acceptWith(pending.token)).status).toBe(404);
    expect(await usersWithEmail("pending@x.com")).toEqual([]);
  });

  it.each(LOSSES)("keeps accepted invites and other admins' invites on %s them", async (_label, change) => {
    const { sender, other } = await twoAdmins();
    const accepted = await sendInvite(sender.headers, "accepted@x.com");
    expect((await acceptWith(accepted.token)).status).toBe(201);
    const others = await sendInvite(other.headers, "others@x.com");

    await updateUser(other.user, sender.user.id, change);

    expect(await storedEmails()).toEqual(["accepted@x.com", "others@x.com"]);
    expect(await usersWithEmail("accepted@x.com")).toHaveLength(1);
    expect((await acceptWith(others.token)).status).toBe(201);
  });

  it("deletes nothing when the admin is renamed, moved to a team or sent their current values", async () => {
    const { sender, other } = await twoAdmins();
    const team = await insertTeam("Development");
    await sendInvite(sender.headers, "a@x.com");
    const before = await storedInvites();

    await updateUser(other.user, sender.user.id, { name: "Renamed" });
    await updateUser(other.user, sender.user.id, { teamId: team.id });
    await updateUser(other.user, sender.user.id, { role: "admin", active: true });

    expect(await storedInvites()).toEqual(before);
  });

  it.each(LOSSES)("deletes nothing when %s an admin is refused", async (_label, change) => {
    const sender = await loginAs("admin");
    await sendInvite(sender.headers, "a@x.com");
    const before = await storedInvites();

    const actor = { ...sender.user, id: UNKNOWN_ID };
    await expect(updateUser(actor, sender.user.id, change)).rejects.toMatchObject({ code: "FORBIDDEN" });

    expect(await storedInvites()).toEqual(before);
  });

  it("deletes nothing when demoting the last active admin is refused", async () => {
    const sender = await loginAs("admin");
    await sendInvite(sender.headers, "a@x.com");
    const before = await storedInvites();

    // Only a caller with an out-of-date role for the admin themselves gets as far as this guard.
    const stale = { ...sender.user, role: "front_desk" as const };
    await expect(updateUser(stale, sender.user.id, { role: "front_desk" })).rejects.toMatchObject({ code: "CONFLICT" });

    expect(await storedInvites()).toEqual(before);
  });

  it.each(LOSSES)("refuses an invite that is in flight while %s its sender", async (_label, change) => {
    const { sender, other } = await twoAdmins();
    const earlier = await sendInvite(sender.headers, "earlier@x.com");
    vi.mocked(enqueueEmail).mockClear();

    // Holding the sender's earlier invite stops the change after it has locked the admins and
    // before it commits. The new invite is sent in that window.
    const requests = await db.transaction(async (tx) => {
      await tx.select().from(invites).where(eq(invites.id, earlier.id)).for("update");
      const update = updateUser(other.user, sender.user.id, change);
      await waitForBlocked(1);
      const create = invite(sender.headers, { email: "late@x.com", role: "admin" });
      await waitForBlocked(2);
      return { update, create };
    });

    await requests.update;
    expect((await requests.create).status).toBe(403);
    expect(await storedInvites()).toEqual([]);
    expect(queuedEmails()).toEqual([]);
  });

  it.each(LOSSES)("deletes an invite that was stored just before %s its sender", async (_label, change) => {
    const { sender, other } = await twoAdmins();
    // Sending the same email again makes the new invite wait for this row, holding its sender.
    const earlier = await sendInvite(sender.headers, "a@x.com");

    const requests = await db.transaction(async (tx) => {
      await tx.select().from(invites).where(eq(invites.id, earlier.id)).for("update");
      const create = invite(sender.headers, { email: "a@x.com", role: "admin" });
      await waitForBlocked(1);
      const update = updateUser(other.user, sender.user.id, change);
      await waitForBlocked(2);
      return { update, create };
    });

    expect((await requests.create).status).toBe(201);
    await requests.update;
    expect(await storedInvites()).toEqual([]);
  });

  it.each(LOSSES)("keeps the account from an accept that commits before %s the sender", async (_label, change) => {
    const { sender, other } = await twoAdmins();
    const { id, token } = await sendInvite(sender.headers, "a@x.com");
    const rollback = new Error("rollback");
    let accepting!: ReturnType<typeof accept>;
    let updating!: ReturnType<typeof updateUser>;

    // An uncommitted user with the same email stops the accept after it has claimed the invite.
    await expect(
      db.transaction(async (tx) => {
        await tx.insert(user).values({ name: "Holder", email: "a@x.com" });
        accepting = acceptWith(token);
        await waitForBlocked(1);
        updating = updateUser(other.user, sender.user.id, change);
        await waitForBlocked(2);
        throw rollback;
      }),
    ).rejects.toBe(rollback);

    expect((await accepting).status).toBe(201);
    await updating;
    expect(await usersWithEmail("a@x.com")).toHaveLength(1);
    expect(await storedInvites()).toMatchObject([{ id, acceptedAt: expect.any(Date) }]);
  });

  it("gives 404 to an accept that comes while the sender is being deactivated", async () => {
    const { sender, other } = await twoAdmins();
    const { token } = await sendInvite(sender.headers, "a@x.com");

    // Deactivation also ends the sender's sessions. Holding one stops it before it commits.
    const requests = await db.transaction(async (tx) => {
      await tx.select().from(session).where(eq(session.userId, sender.user.id)).for("update");
      const update = updateUser(other.user, sender.user.id, { active: false });
      await waitForBlocked(1);
      const accepting = acceptWith(token);
      await waitForBlocked(2);
      return { update, accepting };
    });

    await requests.update;
    expect((await requests.accepting).status).toBe(404);
    expect(await usersWithEmail("a@x.com")).toEqual([]);
  });
});
