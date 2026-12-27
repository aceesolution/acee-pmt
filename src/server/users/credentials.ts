import { hashPassword } from "better-auth/crypto";
import type { DbExecutor } from "@/db/client";
import { account, user } from "@/db/schema";
import type { Role } from "@/lib/roles";

export type NewUserWithPassword = {
  email: string;
  name: string;
  role: Role;
  teamId: string | null;
  password: string;
};

/** Inserts a user plus the Better Auth "credential" account holding the scrypt password hash. */
export async function createUserWithPassword(executor: DbExecutor, input: NewUserWithPassword) {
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
    password: await hashPassword(input.password),
  });
  return created;
}
