import { eq } from "drizzle-orm";
import { byName } from "@/db/by-name";
import { type DbExecutor, db } from "@/db/client";
import { isUniqueViolation } from "@/db/errors";
import { teams } from "@/db/schema";
import { ApiError } from "@/server/http/errors";

const teamColumns = { id: teams.id, name: teams.name };

export async function listTeams() {
  return db.select(teamColumns).from(teams).orderBy(byName(teams.name), teams.id);
}

export async function createTeam(name: string) {
  try {
    const [team] = await db.insert(teams).values({ name }).returning(teamColumns);
    return team;
  } catch (err) {
    if (isUniqueViolation(err)) throw new ApiError("CONFLICT", "A team with this name already exists");
    throw err;
  }
}

export async function renameTeam(id: string, name: string) {
  try {
    const [team] = await db.update(teams).set({ name }).where(eq(teams.id, id)).returning(teamColumns);
    if (!team) throw new ApiError("NOT_FOUND", "Team not found");
    return team;
  } catch (err) {
    if (isUniqueViolation(err)) throw new ApiError("CONFLICT", "A team with this name already exists");
    throw err;
  }
}

/** Used by other modules to validate a `teamId` field. */
export async function assertTeamExists(teamId: string, executor: DbExecutor = db): Promise<void> {
  const [row] = await executor.select({ id: teams.id }).from(teams).where(eq(teams.id, teamId));
  if (!row) {
    throw new ApiError("VALIDATION_FAILED", "Some fields are invalid", {
      issues: [{ path: "teamId", message: "Team not found" }],
    });
  }
}
