import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Better Auth's own limiter is off under NODE_ENV=test, so these build a second instance as
 * production would. Its counters are keyed by address and path, so each test uses its own address.
 */
let route: typeof import("@/app/api/auth/[...all]/route");

beforeAll(async () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.resetModules();
  route = await import("@/app/api/auth/[...all]/route");
  const { getAuth } = await import("@/server/auth/auth");
  await getAuth().$context;
});

afterAll(() => {
  vi.unstubAllEnvs();
});

/** How many requests from `ip` get through before the first 429. */
async function allowed(ip: string, method: "GET" | "POST", path: string) {
  for (let count = 0; count <= 1100; count++) {
    const res = await route[method](
      new Request(`http://localhost:3000/api/auth${path}`, {
        method,
        headers: { "x-forwarded-for": ip, "content-type": "application/json" },
        body: method === "POST" ? "{}" : undefined,
      }),
    );
    if (res.status === 429) return count;
  }
  throw new Error(`never limited: ${path}`);
}

describe("per-address limits", () => {
  it.each([
    ["192.0.2.1", "POST", "/sign-in/email", 30],
    ["192.0.2.2", "POST", "/request-password-reset", 10],
    ["192.0.2.3", "GET", "/get-session", 1000],
    ["192.0.2.4", "POST", "/sign-out", 100],
  ] as const)("from %s, %s %s allows %i requests", async (ip, method, path, max) => {
    expect(await allowed(ip, method, path)).toBe(max);
  });

  it("uses the intended windows", async () => {
    const { getAuth } = await import("@/server/auth/auth");
    expect(getAuth().options.rateLimit).toMatchObject({
      enabled: true,
      window: 60,
      max: 100,
      customRules: {
        "/sign-in/email": { window: 60, max: 30 },
        "/request-password-reset": { window: 300, max: 10 },
        "/get-session": { window: 60, max: 1000 },
      },
    });
  });
});
