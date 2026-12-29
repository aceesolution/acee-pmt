import { eq } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { user } from "@/db/schema";
import { ApiError } from "@/server/http/errors";
import type { Actor } from "@/server/permissions/permissions";

/**
 * The actor as they are now: the session was read before this transaction, so their role or team may
 * have changed. They cannot change again until it ends. It must be the transaction's first lock.
 */
export async function lockActor(tx: Tx, userId: string): Promise<Actor> {
  const [actor] = await tx
    .select({ id: user.id, role: user.role, teamId: user.teamId, active: user.active })
    .from(user)
    .where(eq(user.id, userId))
    .for("share");
  if (!actor?.active) throw new ApiError("FORBIDDEN", "You don't have permission to do this");
  return { id: actor.id, role: actor.role, teamId: actor.teamId };
}
