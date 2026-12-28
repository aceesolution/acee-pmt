import { eq } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { user } from "@/db/schema";
import { ApiError } from "@/server/http/errors";

/**
 * The session was read before this transaction, so the actor may have lost admin since. The lock
 * makes updateUser wait for this write to finish, or this wait for updateUser and refuse.
 * It must be the transaction's first lock: taken after another row, it can deadlock with updateUser.
 */
export async function assertStillActiveAdmin(tx: Tx, userId: string): Promise<void> {
  // "share", not "update": one admin's writes need not wait for each other.
  const [actor] = await tx
    .select({ role: user.role, active: user.active })
    .from(user)
    .where(eq(user.id, userId))
    .for("share");
  if (!actor?.active || actor.role !== "admin") {
    throw new ApiError("FORBIDDEN", "You don't have permission to do this");
  }
}
