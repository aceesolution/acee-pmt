import type { Tx } from "@/db/client";
import { activity } from "@/db/schema";

export type ActivityType =
  | "board.created"
  | "board.renamed"
  | "board.background_changed"
  | "board.closed"
  | "board.reopened";

/** Call it in the transaction of the change, so that neither is stored without the other. */
export async function recordActivity(
  tx: Tx,
  entry: { boardId: string; cardId?: string; actorId: string; type: ActivityType; data?: Record<string, unknown> },
): Promise<void> {
  await tx.insert(activity).values(entry);
}
