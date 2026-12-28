import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/db/client";
import { session, teams, user, verification } from "@/db/schema";
import { GET, POST } from "@/app/api/auth/[...all]/route";
import { getAuth } from "@/server/auth/auth";
import { getSessionUser } from "@/server/auth/session";
import type { EmailMessage } from "@/server/email/templates";
import { authPost, lastResetToken, readUser, requestResetToken } from "./helpers/auth-http";
import { whileWritesFail } from "./helpers/db";
import { call } from "./helpers/http";
import { createUser, loginAs, signIn } from "./helpers/users";

vi.mock("@/server/jobs/queue", () => ({ enqueueEmail: vi.fn() }));
const { enqueueEmail } = await import("@/server/jobs/queue");

beforeEach(() => {
  vi.mocked(enqueueEmail).mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("auth", () => {
  it("signs in with email and password and reads the session from the cookie", async () => {
    const u = await createUser({ name: "Asha", role: "team_lead" });
    const { cookie } = await signIn(u.email, u.password);

    const me = await getSessionUser(new Headers({ cookie }));
    expect(me).toMatchObject({ id: u.id, name: "Asha", role: "team_lead", active: true });
  });

  it("issues a bearer token that works without cookies", async () => {
    const u = await createUser();
    const { token } = await signIn(u.email, u.password);
    expect(token).toBeTruthy();

    const me = await getSessionUser(new Headers({ authorization: `Bearer ${token}` }));
    expect(me?.id).toBe(u.id);
  });

  it("rejects a wrong password", async () => {
    const u = await createUser();
    await expect(signIn(u.email, "wrong-password-123")).rejects.toThrow(/sign-in failed/);
  });

  it("refuses to start a session for a deactivated user", async () => {
    const u = await createUser();
    await db.update(user).set({ active: false }).where(eq(user.id, u.id));
    await expect(signIn(u.email, u.password)).rejects.toThrow(/sign-in failed/);
  });

  it("has public sign-up turned off", async () => {
    await expect(
      getAuth().api.signUpEmail({
        body: { email: "new@test.local", password: "long-enough-password", name: "New" },
      }),
    ).rejects.toThrow();
  });

  it("emails a reset link, resets the password and revokes old sessions", async () => {
    const u = await createUser();
    const { cookie } = await signIn(u.email, u.password);

    await getAuth().api.requestPasswordReset({ body: { email: u.email, redirectTo: "/reset-password" } });
    const message = vi.mocked(enqueueEmail).mock.calls.at(-1)?.[0] as EmailMessage;
    expect(message.to).toBe(u.email);
    const token = message.text.match(/reset-password\/([^?\s]+)/)?.[1];
    expect(token).toBeTruthy();

    await getAuth().api.resetPassword({ body: { newPassword: "a-brand-new-password", token: token! } });

    expect(await getSessionUser(new Headers({ cookie }))).toBeNull();
    await expect(signIn(u.email, u.password)).rejects.toThrow();
    await expect(signIn(u.email, "a-brand-new-password")).resolves.toBeTruthy();
  });

  it("does not store the reset token in readable form", async () => {
    const u = await createUser();
    const token = await requestResetToken(u.email);

    const rows = await db.select().from(verification);
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  it("accepts a reset token only once", async () => {
    const u = await createUser();
    const token = await requestResetToken(u.email);
    await getAuth().api.resetPassword({ body: { newPassword: "first-new-password", token } });

    await expect(
      getAuth().api.resetPassword({ body: { newPassword: "second-new-password", token } }),
    ).rejects.toThrow(/invalid token/i);
    await expect(signIn(u.email, "first-new-password")).resolves.toBeTruthy();
    await expect(signIn(u.email, "second-new-password")).rejects.toThrow(/sign-in failed/);
  });

  it("stops accepting a user who is deactivated after signing in", async () => {
    const u = await createUser();
    const { cookie, token } = await signIn(u.email, u.password);
    const viaCookie = new Headers({ cookie });
    const viaBearer = new Headers({ authorization: `Bearer ${token}` });
    expect(await getSessionUser(viaCookie)).not.toBeNull();
    expect(await getSessionUser(viaBearer)).not.toBeNull();

    await db.update(user).set({ active: false }).where(eq(user.id, u.id));

    expect(await getSessionUser(viaCookie)).toBeNull();
    expect(await getSessionUser(viaBearer)).toBeNull();
  });

  it("answers a reset request the same way for an unknown email and queues nothing", async () => {
    const u = await createUser();
    const request = (email: string) =>
      authPost("/request-password-reset", { email, redirectTo: "/reset-password" });

    const unknown = await request("nobody@test.local");
    expect(enqueueEmail).not.toHaveBeenCalled();
    const known = await request(u.email);
    expect(enqueueEmail).toHaveBeenCalledTimes(1);

    expect(unknown.status).toBe(200);
    expect(unknown.status).toBe(known.status);
    expect(unknown.body).toEqual(known.body);
  });

  it("does not let sign-in set role, team or active", async () => {
    const u = await createUser();
    const [team] = await db.insert(teams).values({ name: "Other" }).returning();

    const res = await authPost("/sign-in/email", {
      email: u.email,
      password: u.password,
      role: "admin",
      teamId: team.id,
      active: false,
    });

    expect(res.status).toBe(200);
    expect(await readUser(u.id)).toMatchObject({ role: "member", teamId: null, active: true });
  });

  it("does not let update calls set role, team or active", async () => {
    const [own, other] = await db.insert(teams).values([{ name: "Own" }, { name: "Other" }]).returning();
    const { user: u, headers } = await loginAs("member", { teamId: own.id });
    const unchanged = { role: "member", teamId: own.id, active: true };
    // Server-side calls skip `disabledPaths`, so this still exercises `input: false`.
    const update = (body: Record<string, unknown>) =>
      getAuth().api.updateUser({ body, headers: new Headers(headers) });

    // A permitted update works, so the refusals below are not caused by a broken call.
    await update({ name: "Renamed" });

    for (const attempt of [{ role: "admin" }, { teamId: other.id }, { active: true }]) {
      await expect(update(attempt)).rejects.toThrow(/not allowed/);
    }
    // Empty values are not rejected by Better Auth, so check they are ignored.
    await update({ name: "Again", role: "", teamId: null, active: false });
    expect(await readUser(u.id)).toMatchObject({ ...unchanged, name: "Again" });

    // Over HTTP the endpoints do not exist at all.
    for (const path of ["/update-user", "/update-session"]) {
      const res = await POST(
        new Request(`http://localhost:3000/api/auth${path}`, {
          method: "POST",
          headers: { origin: "http://localhost:3000", "content-type": "application/json", ...headers },
          body: JSON.stringify({ name: "Over HTTP" }),
        }),
      );
      expect(res.status).toBe(404);
    }
    expect((await readUser(u.id)).name).toBe("Again");
  });
});

describe("session renewal", () => {
  const day = 24 * 60 * 60 * 1000;

  /** A session past `updateAge` (1 day into its 7), so reading it may renew it. */
  async function agedSession() {
    const u = await createUser();
    const credentials = await signIn(u.email, u.password);
    const expiresAt = new Date(Date.now() + 2 * day);
    await db.update(session).set({ expiresAt }).where(eq(session.userId, u.id));
    const readExpiry = async () => {
      const [row] = await db.select().from(session).where(eq(session.userId, u.id));
      return row.expiresAt.getTime();
    };
    return { ...credentials, expiresAt: expiresAt.getTime(), readExpiry };
  }

  it("leaves the session alone on a cookie read, which cannot send the new cookie", async () => {
    const { cookie, expiresAt, readExpiry } = await agedSession();
    expect(await getSessionUser(new Headers({ cookie }))).not.toBeNull();
    expect(await readExpiry()).toBe(expiresAt);
  });

  it("extends the session on a bearer read", async () => {
    const { token, readExpiry } = await agedSession();
    expect(await getSessionUser(new Headers({ authorization: `Bearer ${token}` }))).not.toBeNull();
    expect(await readExpiry()).toBeGreaterThan(Date.now() + 6 * day);
  });

  it("treats a session that is deleted while it is being extended as signed out", async () => {
    const { token } = await agedSession();
    const { internalAdapter } = await getAuth().$context;
    const update = internalAdapter.updateSession;
    const spy = vi.spyOn(internalAdapter, "updateSession").mockImplementationOnce(async (...args) => {
      await db.delete(session);
      return update(...args);
    });
    expect(await getSessionUser(new Headers({ authorization: `Bearer ${token}` }))).toBeNull();
    expect(spy).toHaveBeenCalledOnce();
  });

  it("still throws when extending the session fails for another reason", async () => {
    const { token } = await agedSession();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const read = whileWritesFail("sessions", "update", () =>
      getSessionUser(new Headers({ authorization: `Bearer ${token}` })),
    );
    await expect(read).rejects.toMatchObject({ status: "INTERNAL_SERVER_ERROR" });
  });

  it("renews both the row and the cookie on GET /api/auth/get-session", async () => {
    const { cookie, readExpiry } = await agedSession();
    const res = await call(GET, { path: "/api/auth/get-session", headers: { cookie } });

    expect(res.status).toBe(200);
    expect(await readExpiry()).toBeGreaterThan(Date.now() + 6 * day);
    const renewed = res.headers.getSetCookie().find((c) => c.includes("session_token="));
    expect(renewed).toContain("Max-Age=604800");
  });
});

describe("bearer tokens", () => {
  it("accepts the signed token from set-auth-token and refuses the raw one", async () => {
    const u = await createUser();
    const res = await authPost("/sign-in/email", { email: u.email, password: u.password });
    const signed = res.headers.get("set-auth-token")!;
    const raw = (res.body as { token: string }).token;
    expect(signed).not.toBe(raw);

    const read = (token: string) => getSessionUser(new Headers({ authorization: `Bearer ${token}` }));
    expect((await read(signed))?.id).toBe(u.id);
    expect(await read(raw)).toBeNull();
  });

  it("signs out with only the bearer token", async () => {
    const u = await createUser();
    const { token } = await signIn(u.email, u.password);
    const headers = { authorization: `Bearer ${token}` };

    const res = await call(POST, { method: "POST", path: "/api/auth/sign-out", headers, body: {} });

    expect(res.status).toBe(200);
    expect(await getSessionUser(new Headers(headers))).toBeNull();
  });
});

describe("origin check", () => {
  it("refuses a cookie POST from a foreign origin", async () => {
    const { headers } = await loginAs("member");

    const res = await authPost("/sign-out", {}, { ...headers, origin: "https://evil.example" });

    expect(res.status).toBe(403);
    expect(await getSessionUser(new Headers(headers))).not.toBeNull();
    expect((await authPost("/sign-out", {}, headers)).status).toBe(200);
    expect(await getSessionUser(new Headers(headers))).toBeNull();
  });
});

describe("password reset", () => {
  it("refuses an expired reset link", async () => {
    const u = await createUser();
    const token = await requestResetToken(u.email);
    const openLink = () =>
      call(GET, { path: `/api/auth/reset-password/${token}?callbackURL=%2Freset-password` });
    expect((await openLink()).headers.get("location")).toContain(`token=${token}`);

    await db.update(verification).set({ expiresAt: new Date(Date.now() - 1000) });

    expect((await openLink()).headers.get("location")).toContain("error=INVALID_TOKEN");
    const res = await authPost("/reset-password", { newPassword: "a-brand-new-password", token });
    expect(res.status).toBe(400);
    await expect(signIn(u.email, u.password)).resolves.toBeTruthy();
  });

  it("keeps a reset link working for an hour", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const u = await createUser();
    const token = await requestResetToken(u.email);
    const opened = async () =>
      (await call(GET, { path: `/api/auth/reset-password/${token}?callbackURL=%2Freset-password` })).headers.get(
        "location",
      );

    vi.advanceTimersByTime(59 * 60 * 1000);
    expect(await opened()).toContain(`token=${token}`);
    vi.advanceTimersByTime(2 * 60 * 1000);
    expect(await opened()).toContain("error=INVALID_TOKEN");
    const res = await authPost("/reset-password", { newPassword: "a-brand-new-password", token });
    expect(res.status).toBe(400);
  });

  it("refuses passwords that are too short or too long, and keeps the token usable", async () => {
    const u = await createUser();
    const token = await requestResetToken(u.email);
    const reset = (newPassword: string) => authPost("/reset-password", { newPassword, token });

    expect(await reset("x".repeat(9))).toMatchObject({ status: 400, body: { code: "PASSWORD_TOO_SHORT" } });
    expect(await reset("x".repeat(129))).toMatchObject({ status: 400, body: { code: "PASSWORD_TOO_LONG" } });
    expect((await reset("x".repeat(10))).status).toBe(200);
  });

  it("accepts a mixed-case email for signing in and resetting", async () => {
    const u = await createUser({ email: "mixed.case@test.local" });
    const email = "Mixed.Case@TEST.local";

    expect((await authPost("/sign-in/email", { email, password: u.password })).status).toBe(200);
    await authPost("/request-password-reset", { email, redirectTo: "/reset-password" });
    const token = lastResetToken();
    expect((await authPost("/reset-password", { newPassword: "a-brand-new-password", token })).status).toBe(200);
    expect((await authPost("/sign-in/email", { email, password: "a-brand-new-password" })).status).toBe(200);
  });

  it("changes nothing when the new password cannot be saved, so that the same link works on a retry", async () => {
    const u = await createUser();
    const { cookie } = await signIn(u.email, u.password);
    const token = await requestResetToken(u.email);
    const newPassword = "a-brand-new-password";
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    const failed = await whileWritesFail("accounts", "update", () => authPost("/reset-password", { newPassword, token }));
    log.mockRestore();

    expect(failed.status).toBe(500);
    expect((await getSessionUser(new Headers({ cookie })))?.id).toBe(u.id);
    await expect(signIn(u.email, u.password)).resolves.toBeTruthy();

    expect((await authPost("/reset-password", { newPassword, token })).status).toBe(200);
    expect(await getSessionUser(new Headers({ cookie }))).toBeNull();
    await expect(signIn(u.email, newPassword)).resolves.toBeTruthy();
  });

  it("stops the user's other reset links, and nobody else's", async () => {
    const [u, other] = [await createUser(), await createUser()];
    const [first, second] = [await requestResetToken(u.email), await requestResetToken(u.email)];
    const others = await requestResetToken(other.email);
    const reset = (token: string) => authPost("/reset-password", { newPassword: `password-of-${token}`, token });

    expect((await reset(first)).status).toBe(200);

    expect(await reset(second)).toMatchObject({ status: 400, body: { code: "INVALID_TOKEN" } });
    await expect(signIn(u.email, `password-of-${first}`)).resolves.toBeTruthy();
    expect((await reset(others)).status).toBe(200);
  });

  it("answers without waiting for the email to be queued", async () => {
    const u = await createUser();
    vi.mocked(enqueueEmail).mockImplementationOnce(() => new Promise<void>(() => {}));

    const res = await authPost("/request-password-reset", { email: u.email, redirectTo: "/reset-password" });

    expect(res.status).toBe(200);
    expect(enqueueEmail).toHaveBeenCalledTimes(1);
  }, 5_000);

  it("logs a queueing failure without the address or the link", async () => {
    const u = await createUser();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(enqueueEmail).mockImplementationOnce(async (message) => {
      // Database errors can carry the values of the failed statement.
      throw Object.assign(new Error("connection refused"), { code: "ECONNREFUSED", detail: message });
    });

    const res = await authPost("/request-password-reset", { email: u.email, redirectTo: "/reset-password" });
    expect(res.status).toBe(200);

    await vi.waitFor(() =>
      expect(log).toHaveBeenCalledWith("password reset email could not be queued", {
        message: "connection refused",
        code: "ECONNREFUSED",
        stack: expect.any(String),
      }),
    );
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).not.toContain(u.email);
    expect(logged).not.toContain("reset-password/");
    log.mockRestore();
  });
});
