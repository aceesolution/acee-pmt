import { describe, expect, it } from "vitest";
import { GET, POST } from "@/app/api/auth/[...all]/route";
import { getAuth } from "@/server/auth/auth";
import { loginAs } from "./helpers/users";

const DISABLED = [
  "/account-info",
  "/callback/google",
  "/change-email",
  "/change-password",
  "/delete-user",
  "/delete-user/callback",
  "/error",
  "/get-access-token",
  "/link-social",
  "/list-accounts",
  "/list-sessions",
  "/ok",
  "/refresh-token",
  "/revoke-other-sessions",
  "/revoke-session",
  "/revoke-sessions",
  "/send-verification-email",
  "/sign-in/social",
  "/sign-up/email",
  "/unlink-account",
  "/update-session",
  "/update-user",
  "/verify-email",
  "/verify-password",
];

// Sign-in, sign-out, get-session and the two halves of a password reset.
const ENABLED = [
  "/get-session",
  "/request-password-reset",
  "/reset-password",
  "/reset-password/:token",
  "/sign-in/email",
  "/sign-out",
];

async function send(method: "GET" | "POST", path: string, headers: Record<string, string>) {
  const handle = method === "GET" ? GET : POST;
  return handle(
    new Request(`http://localhost:3000/api/auth${path}`, {
      method,
      headers: { origin: "http://localhost:3000", "content-type": "application/json", ...headers },
      body: method === "POST" ? "{}" : undefined,
    }),
  );
}

describe("unused auth endpoints", () => {
  it.each(DISABLED)("%s does not exist", async (path) => {
    const { headers } = await loginAs("member");
    for (const method of ["GET", "POST"] as const) {
      expect((await send(method, path, headers)).status, method).toBe(404);
      expect((await send(method, `${path}/`, headers)).status, `${method} with a slash`).toBe(404);
    }
  });

  it("accounts for every endpoint Better Auth registers, so that a new one is noticed", () => {
    const registered = Object.values(getAuth().api)
      .map((endpoint) => endpoint as { path?: string; options?: { metadata?: { SERVER_ONLY?: boolean } } })
      .filter((endpoint) => endpoint.path && !endpoint.options?.metadata?.SERVER_ONLY)
      .map((endpoint) => endpoint.path!.replace("/callback/:id", "/callback/google"));

    expect(registered.sort()).toEqual([...DISABLED, ...ENABLED].sort());
  });
});
