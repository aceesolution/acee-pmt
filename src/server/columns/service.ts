import { and, eq, isNull, ne } from "drizzle-orm";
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
export async function lockColumn(tx: Tx, id: string) {
  const [found] = await tx.select({ boardId: columns.boardId }).from(columns).where(eq(columns.id, id));
  if (!found) throw new ApiError("NOT_FOUND", "List not found");
  const board = await lockBoard(tx, found.boardId);
  const [column] = await tx.select().from(columns).where(eq(columns.id, id));
  return { board, column };
}

type Place = NonNullable<ReturnType<typeof placeAfter>>;

/** The board's active lists in order. Needs the board lock to stay true. */
async function activeLists(tx: Tx, boardId: string) {
  return tx
    .select({ id: columns.id, position: columns.position })
    .from(columns)
    .where(and(eq(columns.boardId, boardId), isNull(columns.archivedAt)))
    .orderBy(columns.position, columns.id);
}

/** Stores the new keys of the other lists, if any, and returns the key for the list being placed. */
async function takePlace(tx: Tx, { position, renumbered }: Place): Promise<string> {
  for (const item of renumbered) {
    await tx.update(columns).set({ position: item.position }).where(eq(columns.id, item.id));
  }
  return position;
}

/** The key for a list placed after the board's last active one. */
async function lastPosition(tx: Tx, boardId: string): Promise<string> {
  const active = await activeLists(tx, boardId);
  return takePlace(tx, placeAfter(active, active.at(-1)?.id ?? null)!);
}

export function assertActive(column: { archivedAt: Date | null }): void {
  if (column.archivedAt) throw new ApiError("CONFLICT", "This list is archived. Restore it first.");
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

export async function moveColumn({ id: actorId }: Actor, id: string, afterColumnId: string | null) {
  return db.transaction(async (tx) => {
    const actor = await lockActor(tx, actorId);
    const { board, column } = await lockColumn(tx, id);
    assertCanOnTeam(actor, "lists.manage", board.teamId);
    assertOpen(board);
    assertActive(column);

    const active = await activeLists(tx, board.id);
    const index = active.findIndex((item) => item.id === id);
    const place = placeAfter(active.toSpliced(index, 1), afterColumnId);
    if (!place) {
      throw new ApiError("VALIDATION_FAILED", "Some fields are invalid", {
        issues: [{ path: "afterColumnId", message: "Choose another active list of this board" }],
      });
    }

    if ((active[index - 1]?.id ?? null) !== afterColumnId) {
      const position = await takePlace(tx, place);
      await tx.update(columns).set({ position }).where(eq(columns.id, id));
      await recordActivity(tx, {
        boardId: board.id,
        actorId: actor.id,
        type: "column.moved",
        data: { columnId: id, name: column.name },
      });
    }
    const [moved] = await tx.select(columnColumns).from(columns).where(eq(columns.id, id));
    return moved;
  });
}

/** Moves the board's Done marker to this list. A card is completed exactly while its list is the Done list. */
export async function makeColumnDone({ id: actorId }: Actor, id: string) {
  return db.transaction(async (tx) => {
    const actor = await lockActor(tx, actorId);
    const { board, column } = await lockColumn(tx, id);
    assertCanOnTeam(actor, "lists.manage", board.teamId);
    assertOpen(board);
    assertActive(column);

    if (!column.isDone) {
      // The old marker goes first: the database allows one Done list per board.
      const [old] = await tx
        .update(columns)
        .set({ isDone: false })
        .where(and(eq(columns.boardId, board.id), eq(columns.isDone, true), ne(columns.id, id)))
        .returning({ id: columns.id, name: columns.name });
      await tx.update(columns).set({ isDone: true }).where(eq(columns.id, id));
      // Archived cards too, so that a restored card is right. The version stays: nobody edited the cards.
      if (old) await tx.update(cards).set({ completedAt: null }).where(eq(cards.columnId, old.id));
      await tx.update(cards).set({ completedAt: new Date() }).where(eq(cards.columnId, id));
      await recordActivity(tx, {
        boardId: board.id,
        actorId: actor.id,
        type: "column.made_done",
        data: { columnId: id, name: column.name, fromColumnId: old?.id ?? null, from: old?.name ?? null },
      });
    }
    const [marked] = await tx.select(columnColumns).from(columns).where(eq(columns.id, id));
    return marked;
  });
}
