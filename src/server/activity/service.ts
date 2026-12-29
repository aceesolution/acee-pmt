import { sql } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { activity } from "@/db/schema";

export type ActivityType =
  | "board.created"
  | "board.renamed"
  | "board.background_changed"
  | "board.closed"
  | "board.reopened"
  | "column.created"
  | "column.renamed"
  | "column.limit_changed"
  | "column.archived"
  | "column.restored"
  | "column.moved"
  | "column.made_done"
  | "card.created"
  | "card.renamed"
  | "card.project_changed"
  | "card.moved"
  | "card.archived"
  | "card.restored";

/** Call it in the transaction of the change, so that neither is stored without the other. */
export async function recordActivity(
  tx: Tx,
  entry: { boardId: string; cardId?: string; actorId: string; type: ActivityType; data?: Record<string, unknown> },
): Promise<void> {
  // now() is the start of the transaction, so it is the same for every row that one request writes.
  await tx.insert(activity).values({ ...entry, createdAt: sql`clock_timestamp()` });
}
