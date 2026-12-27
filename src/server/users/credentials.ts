import { hashPassword } from "better-auth/crypto";
import type { DbExecutor } from "@/db/client";
import { account, user } from "@/db/schema";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "@/lib/password-policy";
import type { Role } from "@/lib/roles";
import { ApiError } from "@/server/http/errors";

export type NewUserWithPassword = {
  email: string;
  name: string;
  role: Role;
  teamId: string | null;
  password: string;
};

/** Inserts a user plus the Better Auth "credential" account holding the scrypt password hash. */
export async function createUserWithPassword(executor: DbExecutor, input: NewUserWithPassword) {
  const { length } = input.password;
  if (length < MIN_PASSWORD_LENGTH || length > MAX_PASSWORD_LENGTH) {
    throw new ApiError("VALIDATION_FAILED", "Some fields are invalid", {
      issues: [
        { path: "password", message: `Use ${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters` },
      ],
    });
  }
  // Before the first insert, so a failure here cannot leave a user without a password.
  const passwordHash = await hashPassword(input.password);
  const [created] = await executor
    .insert(user)
    .values({
      email: input.email.toLowerCase(),
      name: input.name,
      emailVerified: true,
      role: input.role,
      teamId: input.teamId,
      active: true,
    })
    .returning();
  await executor.insert(account).values({
    userId: created.id,
    accountId: created.id,
    providerId: "credential",
    password: passwordHash,
  });
  return created;
}
