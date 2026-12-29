import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSessionUser } from "@/server/auth/session";
import { authPost, requestResetToken } from "./helpers/auth-http";
import { createUser } from "./helpers/users";

vi.mock("@/server/jobs/queue", () => ({ enqueueEmail: vi.fn() }));
const { enqueueEmail } = await import("@/server/jobs/queue");

beforeEach(() => {
  vi.mocked(enqueueEmail).mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

// The same addresses are used in several tests: limiter state must be reset between them.
const EMAIL = "staff@test.local";
const UNKNOWN = "nobody@test.local";
const WRONG = "wrong-password-123";
const OWNER_IP = "198.51.100.9";

const signInAs = (email: string, password: string, ip = "203.0.113.1") =>
  authPost("/sign-in/email", { email, password }, { "x-forwarded-for": ip });

const resetFrom = (ip: string, token: string, newPassword: string) =>
  authPost("/reset-password", { token, newPassword }, { "x-forwarded-for": ip });

async function statuses(count: number, request: (i: number) => Promise<{ status: number }>) {
  const seen: number[] = [];
  for (let i = 0; i < count; i++) seen.push((await request(i)).status);
  return seen;
}

describe("failed sign-ins per email", () => {
  it("allows 10 from one address, then refuses even the right password there", async () => {
    const u = await createUser({ email: EMAIL });
    const other = await createUser();

    expect(await statuses(10, () => signInAs(EMAIL, WRONG))).toEqual(Array(10).fill(401));

    const blocked = await signInAs(EMAIL, u.password);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("set-auth-token")).toBeNull();
    expect((await signInAs(other.email, other.password)).status).toBe(200);
  });

  it("does not stop the owner at another address, however often the blocked one tries", async () => {
    const u = await createUser({ email: EMAIL });
    await statuses(60, () => signInAs(EMAIL, WRONG));
    expect((await signInAs(EMAIL, u.password, OWNER_IP)).status).toBe(200);
  });

  it("allows 50 from all addresses together", async () => {
    const u = await createUser({ email: EMAIL });
    expect(await statuses(50, (i) => signInAs(EMAIL, WRONG, `203.0.113.${i}`))).toEqual(Array(50).fill(401));
    expect((await signInAs(EMAIL, u.password, OWNER_IP)).status).toBe(429);
  });

  it("keeps the count of other addresses after a successful sign-in", async () => {
    const u = await createUser({ email: EMAIL });
    await statuses(10, () => signInAs(EMAIL, WRONG));
    await statuses(39, (i) => signInAs(EMAIL, WRONG, `203.0.113.${100 + i}`));

    expect((await signInAs(EMAIL, u.password, OWNER_IP)).status).toBe(200);

    expect((await signInAs(EMAIL, u.password)).status).toBe(429);
    expect((await signInAs(EMAIL, WRONG, OWNER_IP)).status).toBe(401);
    expect((await signInAs(EMAIL, WRONG, "198.51.100.10")).status).toBe(429);
  });

  it("opens again after 15 minutes", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const u = await createUser({ email: EMAIL });
    await statuses(10, () => signInAs(EMAIL, WRONG));

    vi.advanceTimersByTime(15 * 60 * 1000 - 1000);
    expect((await signInAs(EMAIL, u.password)).status).toBe(429);
    vi.advanceTimersByTime(1000);
    expect((await signInAs(EMAIL, u.password)).status).toBe(200);
  });

  it("is cleared by a successful sign-in", async () => {
    const u = await createUser({ email: EMAIL });
    await statuses(9, () => signInAs(EMAIL, WRONG));
    const ok = await signInAs(EMAIL, u.password);
    expect(ok.status).toBe(200);
    expect(await getSessionUser(new Headers({ authorization: `Bearer ${ok.headers.get("set-auth-token")}` }))).not.toBeNull();

    expect(await statuses(11, () => signInAs(EMAIL, WRONG))).toEqual([...Array(10).fill(401), 429]);
  });

  it("is cleared by a password reset", async () => {
    await createUser({ email: EMAIL });
    await statuses(10, () => signInAs(EMAIL, WRONG));
    expect((await signInAs(EMAIL, WRONG)).status).toBe(429);

    const token = await requestResetToken(EMAIL);
    const newPassword = "brand-new-password-456";
    expect((await resetFrom("203.0.113.1", token, newPassword)).status).toBe(200);

    expect((await signInAs(EMAIL, newPassword)).status).toBe(200);
  });

  it("of all addresses together is cleared by a password reset, but not the block of another address", async () => {
    await createUser({ email: EMAIL });
    await statuses(10, () => signInAs(EMAIL, WRONG));
    await statuses(40, (i) => signInAs(EMAIL, WRONG, `203.0.113.${100 + i}`));
    expect((await signInAs(EMAIL, WRONG, OWNER_IP)).status).toBe(429);

    const token = await requestResetToken(EMAIL);
    const newPassword = "brand-new-password-456";
    expect((await resetFrom(OWNER_IP, token, newPassword)).status).toBe(200);

    expect((await signInAs(EMAIL, newPassword, OWNER_IP)).status).toBe(200);
    expect((await signInAs(EMAIL, newPassword)).status).toBe(429);
  });

  it("does not count successful sign-ins", async () => {
    const u = await createUser({ email: EMAIL });
    expect(await statuses(55, () => signInAs(EMAIL, u.password))).toEqual(Array(55).fill(200));
  });

  it("counts differently written forms of an address together", async () => {
    await createUser({ email: EMAIL });
    await statuses(5, () => signInAs("STAFF@Test.Local", WRONG));
    await statuses(5, () => signInAs(`  ${EMAIL} `, WRONG));
    expect((await signInAs(EMAIL, WRONG)).status).toBe(429);
  });

  it("holds when guesses arrive in parallel", async () => {
    await createUser({ email: EMAIL });
    const results = await Promise.all(Array.from({ length: 25 }, () => signInAs(EMAIL, WRONG)));
    const seen = results.map((r) => r.status);
    expect(seen.filter((s) => s === 401)).toHaveLength(10);
    expect(seen.filter((s) => s === 429)).toHaveLength(15);
  });

  it("answers the same way for an address with no account", async () => {
    await createUser({ email: EMAIL });
    await statuses(10, () => signInAs(EMAIL, WRONG));
    await statuses(10, () => signInAs(UNKNOWN, WRONG));

    const known = await signInAs(EMAIL, WRONG);
    const unknown = await signInAs(UNKNOWN, WRONG);
    expect(unknown.status).toBe(429);
    expect(known.status).toBe(429);
    expect(unknown.body).toEqual(known.body);
    expect([...unknown.headers.keys()]).toEqual([...known.headers.keys()]);
  });

  it("answers the same way for an address with no account when all addresses are blocked", async () => {
    await createUser({ email: EMAIL });
    for (const email of [EMAIL, UNKNOWN]) await statuses(50, (i) => signInAs(email, WRONG, `203.0.113.${i}`));

    const known = await signInAs(EMAIL, WRONG, OWNER_IP);
    const unknown = await signInAs(UNKNOWN, WRONG, OWNER_IP);
    expect([known.status, unknown.status]).toEqual([429, 429]);
    expect(unknown.body).toEqual(known.body);
  });
});

describe("reset requests per email", () => {
  const request = (email: string, ip = "203.0.113.1") =>
    authPost("/request-password-reset", { email, redirectTo: "/reset-password" }, { "x-forwarded-for": ip });

  it("allows 3 in 15 minutes from one address", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await createUser({ email: EMAIL });

    expect(await statuses(3, () => request(EMAIL))).toEqual([200, 200, 200]);
    expect((await request("Staff@TEST.local")).status).toBe(429);
    expect(enqueueEmail).toHaveBeenCalledTimes(3);

    vi.advanceTimersByTime(15 * 60 * 1000 - 1000);
    expect((await request(EMAIL)).status).toBe(429);
    vi.advanceTimersByTime(1000);
    expect((await request(EMAIL)).status).toBe(200);
  });

  it("does not stop the owner at another address, however often the blocked one asks", async () => {
    await createUser({ email: EMAIL });
    await statuses(20, () => request(EMAIL));
    expect((await request(EMAIL, OWNER_IP)).status).toBe(200);
    expect(enqueueEmail).toHaveBeenCalledTimes(4);
  });

  it("allows 10 from all addresses together", async () => {
    await createUser({ email: EMAIL });
    expect(await statuses(10, (i) => request(EMAIL, `203.0.113.${i}`))).toEqual(Array(10).fill(200));
    expect((await request(EMAIL, OWNER_IP)).status).toBe(429);
    expect(enqueueEmail).toHaveBeenCalledTimes(10);
  });

  it("answers the same way for an address with no account", async () => {
    await createUser({ email: EMAIL });
    await statuses(3, () => request(EMAIL));
    await statuses(3, () => request(UNKNOWN));

    const known = await request(EMAIL);
    const unknown = await request(UNKNOWN);
    expect(unknown.status).toBe(429);
    expect(known.status).toBe(429);
    expect(unknown.body).toEqual(known.body);
  });
});
