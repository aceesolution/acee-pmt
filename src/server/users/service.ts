import { and, asc, eq, isNull } from "drizzle-orm";
import { byName } from "@/db/by-name";
import { db } from "@/db/client";
import { invites, session, user } from "@/db/schema";
import { roleRequiresTeam, type Role } from "@/lib/roles";
import { ApiError } from "@/server/http/errors";
import type { Actor } from "@/server/permissions/permissions";
import { assertTeamExists } from "@/server/teams/service";

const userColumns = {
  id: user.id,
  name: user.name,
  email: user.email,
  role: user.role,
  teamId: user.teamId,
  active: user.active,
  image: user.image,
  timeZone: user.timeZone,
};

export async function listUsers({ includeInactive }: { includeInactive: boolean }) {
  const query = db.select(userColumns).from(user).orderBy(byName(user.name), user.id);
  return includeInactive ? query : query.where(eq(user.active, true));
}

export async function getUser(id: string) {
  const [row] = await db.select(userColumns).from(user).where(eq(user.id, id));
  if (!row) throw new ApiError("NOT_FOUND", "User not found");
  return row;
}

export type UserPatch = { name?: string; role?: Role; teamId?: string | null; active?: boolean };

export async function updateUser(actor: Actor, id: string, patch: UserPatch) {
  // PostgreSQL matches a UUID in either case, but the comparisons below are exact.
  const userId = id.toLowerCase();
  const changesOwnRole = patch.role !== undefined && patch.role !== actor.role;
  if (userId === actor.id && (changesOwnRole || patch.active === false)) {
    throw new ApiError("VALIDATION_FAILED", "You can't change your own role or deactivate yourself");
  }

  return db.transaction(async (tx) => {
    // Lock every active admin, in a fixed order and before the target row, so two admins
    // demoting each other at the same moment can neither both succeed nor deadlock. The actor must
    // be one of them: their session was read before the body, which they can hold back.
    // "no key update", not "update": saving a project makes a foreign key lock on its default assignee
    // while it holds its editor, and that must not wait for this.
    const activeAdmins = await tx
      .select({ id: user.id })
      .from(user)
      .where(and(eq(user.role, "admin"), eq(user.active, true)))
      .orderBy(asc(user.id))
      .for("no key update");
    if (!activeAdmins.some((admin) => admin.id === actor.id)) {
      throw new ApiError("FORBIDDEN", "You don't have permission to do this");
    }

    const [current] = await tx.select().from(user).where(eq(user.id, userId)).for("update");
    if (!current) throw new ApiError("NOT_FOUND", "User not found");

    const next = {
      name: patch.name ?? current.name,
      role: patch.role ?? current.role,
      teamId: patch.teamId !== undefined ? patch.teamId : current.teamId,
      active: patch.active ?? current.active,
    };

    // Only when the patch touches them, so a user who has no team can still be renamed or deactivated.
    const changesPlacement = patch.role !== undefined || patch.teamId !== undefined;
    if (changesPlacement && roleRequiresTeam(next.role) && !next.teamId) {
      throw new ApiError("VALIDATION_FAILED", "Some fields are invalid", {
        issues: [{ path: "teamId", message: "Team leads and members need a team" }],
      });
    }
    if (patch.teamId) await assertTeamExists(patch.teamId, tx);

    const losesAdmin = current.role === "admin" && current.active && (next.role !== "admin" || !next.active);
    if (losesAdmin && !activeAdmins.some((admin) => admin.id !== userId)) {
      throw new ApiError("CONFLICT", "There must be at least one active admin");
    }

    const [updated] = await tx.update(user).set(next).where(eq(user.id, userId)).returning(userColumns);
    // Their unused invites go too: a link they sent themselves could otherwise undo this.
    // createInvite locks its sender's row (assertStillActiveAdmin), so none can be stored after this commits.
    if (losesAdmin) await tx.delete(invites).where(and(eq(invites.invitedBy, userId), isNull(invites.acceptedAt)));
    // Both directions: a session must not outlive deactivation, nor come back with reactivation.
    if (next.active !== current.active) await tx.delete(session).where(eq(session.userId, userId));
    return updated;
  });
}

export async function updateMe(id: string, patch: { name?: string; timeZone?: string }) {
  const [updated] = await db.update(user).set(patch).where(eq(user.id, id)).returning(userColumns);
  return updated;
}
