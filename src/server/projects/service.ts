import { eq, isNull, sql } from "drizzle-orm";
import { byName } from "@/db/by-name";
import { type Tx, db } from "@/db/client";
import { projects, user } from "@/db/schema";
import { assertStillActiveAdmin } from "@/server/auth/active-admin";
import { ApiError } from "@/server/http/errors";
import type { Actor } from "@/server/permissions/permissions";
import { assertTeamExists } from "@/server/teams/service";

const projectColumns = {
  id: projects.id,
  name: projects.name,
  clientName: projects.clientName,
  teamId: projects.teamId,
  defaultAssigneeId: projects.defaultAssigneeId,
  archivedAt: projects.archivedAt,
};

async function assertActiveUser(tx: Tx, userId: string): Promise<void> {
  const [row] = await tx.select({ active: user.active }).from(user).where(eq(user.id, userId));
  if (!row?.active) {
    throw new ApiError("VALIDATION_FAILED", "Some fields are invalid", {
      issues: [{ path: "defaultAssigneeId", message: "Default assignee must be an active user" }],
    });
  }
}

export async function listProjects({ includeArchived }: { includeArchived: boolean }) {
  const query = db
    .select(projectColumns)
    .from(projects)
    .orderBy(byName(projects.clientName), byName(projects.name), projects.id);
  return includeArchived ? query : query.where(isNull(projects.archivedAt));
}

export async function createProject(
  actor: Actor,
  input: { name: string; clientName: string; teamId: string; defaultAssigneeId: string | null },
) {
  return db.transaction(async (tx) => {
    await assertStillActiveAdmin(tx, actor.id);
    await assertTeamExists(input.teamId, tx);
    if (input.defaultAssigneeId) await assertActiveUser(tx, input.defaultAssigneeId);
    const [project] = await tx.insert(projects).values(input).returning(projectColumns);
    return project;
  });
}

export async function updateProject(
  actor: Actor,
  id: string,
  patch: {
    name?: string;
    clientName?: string;
    teamId?: string;
    defaultAssigneeId?: string | null;
    archived?: boolean;
  },
) {
  const { archived, ...fields } = patch;
  // Decided inside the UPDATE, so that archiving again keeps the first date even when two
  // requests arrive at the same moment.
  const archivedAt = archived ? sql`coalesce(${projects.archivedAt}, now())` : null;
  const values = { ...fields, ...(archived === undefined ? {} : { archivedAt }) };
  return db.transaction(async (tx) => {
    await assertStillActiveAdmin(tx, actor.id);
    if (fields.teamId) await assertTeamExists(fields.teamId, tx);
    if (fields.defaultAssigneeId) await assertActiveUser(tx, fields.defaultAssigneeId);
    const [project] = await tx.update(projects).set(values).where(eq(projects.id, id)).returning(projectColumns);
    if (!project) throw new ApiError("NOT_FOUND", "Project not found");
    return project;
  });
}
