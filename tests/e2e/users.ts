import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "@/db/schema";
import type { Role } from "@/lib/roles";
import { createUserWithPassword } from "@/server/users/credentials";
import { TEAM_NAME, e2eEnv } from "./env";

/** An address and name no other test or earlier run has used. */
export function newPerson() {
  const id = randomUUID().slice(0, 8);
  return { email: `member-${id}@e2e.local`, name: `Member ${id}`, password: "a-strong-password" };
}

/** Someone in the seeded team, written straight to the database, for tests that are not about invites. */
export async function createMember(role: Role = "member") {
  const person = newPerson();
  // Not the app's pool: that one reads DATABASE_URL from the shell, which may be the dev database.
  const pool = new Pool({ connectionString: e2eEnv.DATABASE_URL });
  try {
    const db = drizzle(pool, { schema });
    const [team] = await db.select().from(schema.teams).where(eq(schema.teams.name, TEAM_NAME));
    await createUserWithPassword(db, { ...person, role, teamId: team.id });
  } finally {
    await pool.end();
  }
  return person;
}
