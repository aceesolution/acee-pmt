import { and, eq, isNull } from "drizzle-orm";
import { db, type Tx } from "@/db/client";
import { cards, columns } from "@/db/schema";
import { type ActivityType, recordActivity } from "@/server/activity/service";
import { lockActor } from "@/server/auth/lock-actor";
import { assertOpen, lockBoard } from "@/server/boards/lock-board";
import { ApiError } from "@/server/http/errors";
import { placeAfter } from "@/server/ordering/position";
import { type Actor, assertCanOnTeam } from "@/server/permissions/permissions";

export const columnColumns = {
  id: columns.id,
  boardId: columns.boardId,
  name: columns.name,
  isDone: columns.isDone,
  wipLimit: columns.wipLimit,
  archivedAt: columns.archivedAt,
};

/** Locks the list's board, then reads the list, so nothing about it can change until the transaction ends. */
async function lockColumn(tx: Tx, id: string) {
  const [found] = await tx.select({ boardId: columns.boardId }).from(columns).where(eq(columns.id, id));
  if (!found) throw new ApiError("NOT_FOUND", "List not found");
  const board = await lockBoard(tx, found.boardId);
  const [column] = await tx.select().from(columns).where(eq(columns.id, id));
  return { board, column };
}

/** The key for a list placed after the board's last active one. Needs the board lock. */
async function lastPosition(tx: Tx, boardId: string): Promise<string> {
  const active = await tx
    .select({ id: columns.id, position: columns.position })
    .from(columns)
    .where(and(eq(columns.boardId, boardId), isNull(columns.archivedAt)))
    .orderBy(columns.position, columns.id);
  const { position, renumbered } = placeAfter(active, active.at(-1)?.id ?? null)!;
  for (const item of renumbered) {
    await tx.update(columns).set({ position: item.position }).where(eq(columns.id, item.id));
  }
  return position;
}

async function assertCanArchive(tx: Tx, column: { id: string; isDone: boolean }): Promise<void> {
  if (column.isDone) {
    throw new ApiError("CONFLICT", "This is the Done list. Mark another list as Done before you archive it.");
  }
  const [card] = await tx
    .select({ id: cards.id })
    .from(cards)
    .where(and(eq(cards.columnId, column.id), isNull(cards.archivedAt)))
    .limit(1);
  if (card) throw new ApiError("CONFLICT", "This list still has cards. Move or archive them first.");
}

export async function createColumn({ id: actorId }: Actor, boardId: string, { name }: { name: string }) {
  return db.transaction(async (tx) => {
    const actor = await lockActor(tx, actorId);
    const board = await lockBoard(tx, boardId);
    assertCanOnTeam(actor, "lists.manage", board.teamId);
    assertOpen(board);

    const position = await lastPosition(tx, boardId);
    const [column] = await tx.insert(columns).values({ boardId, name, position }).returning(columnColumns);
    await recordActivity(tx, {
      boardId,
      actorId: actor.id,
      type: "column.created",
      data: { columnId: column.id, name },
    });
    return column;
  });
}

export async function updateColumn(
  { id: actorId }: Actor,
  id: string,
  input: { name?: string; wipLimit?: number | null; archived?: boolean },
) {
  return db.transaction(async (tx) => {
    const actor = await lockActor(tx, actorId);
    const { board, column } = await lockColumn(tx, id);
    assertCanOnTeam(actor, "lists.manage", board.teamId);
    assertOpen(board);

    const changes: Partial<typeof columns.$inferInsert> = {};
    const events: { type: ActivityType; data: Record<string, unknown> }[] = [];
    const name = input.name ?? column.name;
    if (name !== column.name) {
      changes.name = name;
      events.push({ type: "column.renamed", data: { from: column.name, to: name } });
    }
    if (input.wipLimit !== undefined && input.wipLimit !== column.wipLimit) {
      changes.wipLimit = input.wipLimit;
      events.push({ type: "column.limit_changed", data: { name, from: column.wipLimit, to: input.wipLimit } });
    }
    if (input.archived !== undefined && input.archived !== (column.archivedAt !== null)) {
      if (input.archived) await assertCanArchive(tx, column);
      // Its old place may be taken, so a restored list goes to the end.
      else changes.position = await lastPosition(tx, board.id);
      changes.archivedAt = input.archived ? new Date() : null;
      events.push({ type: input.archived ? "column.archived" : "column.restored", data: { name } });
    }

    if (events.length > 0) await tx.update(columns).set(changes).where(eq(columns.id, id));
    for (const { type, data } of events) {
      await recordActivity(tx, { boardId: board.id, actorId: actor.id, type, data: { columnId: id, ...data } });
    }
    const [updated] = await tx.select(columnColumns).from(columns).where(eq(columns.id, id));
    return updated;
  });
}
