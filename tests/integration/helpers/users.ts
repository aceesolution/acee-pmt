import { randomUUID } from "node:crypto";
import { db } from "@/db/client";
import type { Role } from "@/lib/roles";
import { getAuth } from "@/server/auth/auth";
import { createUserWithPassword } from "@/server/users/credentials";

export const TEST_PASSWORD = "correct-horse-battery";

export async function createUser(
  overrides: Partial<{ name: string; email: string; role: Role; teamId: string | null; password: string }> = {},
) {
  const password = overrides.password ?? TEST_PASSWORD;
  const created = await createUserWithPassword(db, {
    name: overrides.name ?? "Test User",
    email: overrides.email ?? `user-${randomUUID()}@test.local`,
    role: overrides.role ?? "member",
    teamId: overrides.teamId ?? null,
    password,
  });
  return { ...created, password };
}

/** Signs in through Better Auth and returns a cookie header (web) and bearer token (apps). */
export async function signIn(email: string, password: string) {
  const res = await getAuth().api.signInEmail({ body: { email, password }, asResponse: true });
  if (!res.ok) throw new Error(`sign-in failed: ${res.status} ${await res.text()}`);
  const cookie = res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  const token = res.headers.get("set-auth-token");
  return { cookie, token };
}

export async function loginAs(
  role: Role,
  extra: Partial<{ name: string; email: string; teamId: string | null }> = {},
) {
  const user = await createUser({ role, ...extra });
  const { cookie, token } = await signIn(user.email, user.password);
  return { user, headers: { cookie }, token };
}
