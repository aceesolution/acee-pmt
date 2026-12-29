import { eq } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { boards } from "@/db/schema";
import { ApiError } from "@/server/http/errors";

/** Changes to one board run one after the other, so what a transaction reads after this stays true. */
export async function lockBoard(tx: Tx, boardId: string) {
  // Not "update": starring a board only needs its row to keep existing.
  const [board] = await tx.select().from(boards).where(eq(boards.id, boardId)).for("no key update");
  if (!board) throw new ApiError("NOT_FOUND", "Board not found");
  return board;
}

/** Call it after the permission check, so that 403 comes before 409. */
export function assertOpen(board: { closedAt: Date | null }): void {
  if (board.closedAt) throw new ApiError("CONFLICT", "This board is closed. Reopen it to make changes.");
}
