import { afterEach, expect, it, vi } from "vitest";
import { createUser } from "./helpers/users";

afterEach(() => {
  vi.unstubAllEnvs();
});

/** The attributes of the cookies that a sign-in sets when the app runs at `appUrl`. */
async function sessionCookie(appUrl: string) {
  vi.stubEnv("APP_URL", appUrl);
  vi.resetModules(); // the settings and the Better Auth instance are kept after the first use
  const { getAuth } = await import("@/server/auth/auth");
  const { email, password } = await createUser();
  const res = await getAuth().api.signInEmail({ body: { email, password }, asResponse: true });
  const cookie = res.headers.getSetCookie().find((c) => c.includes("session_token="));
  return cookie!.split("; ").slice(1);
}

it("keeps the session cookie from scripts and from other sites' requests", async () => {
  const attributes = await sessionCookie("http://localhost:3000");
  expect(attributes).toEqual(expect.arrayContaining(["HttpOnly", "SameSite=Lax"]));
  expect(attributes).not.toContain("Secure"); // a browser would not keep it on http
});

it("sends the session cookie only over https when the app uses https", async () => {
  const attributes = await sessionCookie("https://board.example.com");
  expect(attributes).toEqual(expect.arrayContaining(["HttpOnly", "SameSite=Lax", "Secure"]));
});
