import { and, eq, isNull } from "drizzle-orm";
import { db, type Tx } from "@/db/client";
import { cards, columns, projects } from "@/db/schema";
import { type ActivityType, recordActivity } from "@/server/activity/service";
import { lockActor } from "@/server/auth/lock-actor";
import { assertOpen, lockBoard } from "@/server/boards/lock-board";
import { assertActive, lockColumn } from "@/server/columns/service";
import { ApiError } from "@/server/http/errors";
import { placeAfter } from "@/server/ordering/position";
import { type Actor, assertCanOnTeam } from "@/server/permissions/permissions";

export const cardColumns = {
  id: cards.id,
  boardId: cards.boardId,
  columnId: cards.columnId,
  projectId: cards.projectId,
  title: cards.title,
  version: cards.version,
  createdBy: cards.createdBy,
  completedAt: cards.completedAt,
  archivedAt: cards.archivedAt,
  createdAt: cards.createdAt,
  updatedAt: cards.updatedAt,
};

async function findCard(executor: Pick<Tx, "select">, id: string) {
  const [card] = await executor.select(cardColumns).from(cards).where(eq(cards.id, id));
  if (!card) throw new ApiError("NOT_FOUND", "Card not found");
  return card;
}

/** Locks the card's board, then reads the card, so nothing about it can change until the transaction ends. */
async function lockCard(tx: Tx, id: string) {
  const board = await lockBoard(tx, (await findCard(tx, id)).boardId);
  return { board, card: await findCard(tx, id) };
}

function invalidField(path: string, message: string): ApiError {
  return new ApiError("VALIDATION_FAILED", "Some fields are invalid", { issues: [{ path, message }] });
}

/** Checked before the other rules of a change, so that a client with old data receives the current card. */
function assertCurrent(card: { version: number }, version: number): void {
  if (version !== card.version) {
    throw new ApiError("CONFLICT", "Someone else changed this card. Check it and try again.", { card });
  }
}

function assertNotArchived(card: { archivedAt: Date | null }): void {
  if (card.archivedAt) throw new ApiError("CONFLICT", "This card is archived. Restore it first.");
}

/** The lock keeps the project from being archived until the card is stored. */
async function assertActiveProject(tx: Tx, projectId: string): Promise<void> {
  const [project] = await tx
    .select({ archivedAt: projects.archivedAt })
    .from(projects)
    .where(eq(projects.id, projectId))
    .for("share");
  if (!project || project.archivedAt) {
    throw invalidField("projectId", "Choose a project that is not archived");
  }
}

/** The list's active cards in order. Needs the board lock to stay true. */
async function activeCards(tx: Tx, columnId: string) {
  return tx
    .select({ id: cards.id, position: cards.position })
    .from(cards)
    .where(and(eq(cards.columnId, columnId), isNull(cards.archivedAt)))
    .orderBy(cards.position, cards.id);
}

/** Stores the new keys of the other cards, if any, and returns the key for the card being placed. */
async function takePlace(tx: Tx, { position, renumbered }: NonNullable<ReturnType<typeof placeAfter>>) {
  for (const item of renumbered) {
    await tx.update(cards).set({ position: item.position }).where(eq(cards.id, item.id));
  }
  return position;
}

/** The key for a card placed below the list's last active one. */
async function lastPosition(tx: Tx, columnId: string): Promise<string> {
  const active = await activeCards(tx, columnId);
  return takePlace(tx, placeAfter(active, active.at(-1)?.id ?? null)!);
}

export async function getCard(id: string) {
  return findCard(db, id);
}

export async function createCard(
  { id: actorId }: Actor,
  columnId: string,
  { title, projectId }: { title: string; projectId: string | null },
) {
  return db.transaction(async (tx) => {
    const actor = await lockActor(tx, actorId);
    const { board, column } = await lockColumn(tx, columnId);
    assertCanOnTeam(actor, "cards.create", board.teamId);
    assertOpen(board);
    assertActive(column);
    if (projectId) await assertActiveProject(tx, projectId);

    const [card] = await tx
      .insert(cards)
      .values({
        boardId: board.id,
        columnId,
        projectId,
        title,
        position: await lastPosition(tx, columnId),
        createdBy: actor.id,
        completedAt: column.isDone ? new Date() : null,
      })
      .returning(cardColumns);
    await recordActivity(tx, {
      boardId: board.id,
      cardId: card.id,
      actorId: actor.id,
      type: "card.created",
      data: { title, columnId, column: column.name },
    });
    return card;
  });
}

export async function updateCard(
  { id: actorId }: Actor,
  id: string,
  input: { version: number; title?: string; projectId?: string | null; archived?: boolean },
) {
  return db.transaction(async (tx) => {
    const actor = await lockActor(tx, actorId);
    const { board, card } = await lockCard(tx, id);
    const edits = input.title !== undefined || input.projectId !== undefined;
    if (edits) assertCanOnTeam(actor, "cards.edit", board.teamId);
    if (input.archived !== undefined) assertCanOnTeam(actor, "cards.archive", board.teamId);
    assertOpen(board);
    assertCurrent(card, input.version);
    if (edits && input.archived !== false) assertNotArchived(card);

    const changes: Partial<typeof cards.$inferInsert> = {};
    const events: { type: ActivityType; data: Record<string, unknown> }[] = [];
    if (input.title !== undefined && input.title !== card.title) {
      changes.title = input.title;
      events.push({ type: "card.renamed", data: { from: card.title, to: input.title } });
    }
    if (input.projectId !== undefined && input.projectId !== card.projectId) {
      if (input.projectId) await assertActiveProject(tx, input.projectId);
      changes.projectId = input.projectId;
      events.push({ type: "card.project_changed", data: { from: card.projectId, to: input.projectId } });
    }
    // Archiving an archived card is no change, so it keeps its first date.
    if (input.archived !== undefined && input.archived !== (card.archivedAt !== null)) {
      if (!input.archived) {
        const [list] = await tx.select().from(columns).where(eq(columns.id, card.columnId));
        if (list.archivedAt) throw new ApiError("CONFLICT", "This card's list is archived. Restore the list first.");
        changes.position = await lastPosition(tx, card.columnId);
      }
      changes.archivedAt = input.archived ? new Date() : null;
      events.push({
        type: input.archived ? "card.archived" : "card.restored",
        data: { title: input.title ?? card.title },
      });
    }
    if (events.length === 0) return card;

    const [updated] = await tx
      .update(cards)
      .set({ ...changes, version: card.version + 1 })
      .where(eq(cards.id, id))
      .returning(cardColumns);
    for (const event of events) {
      await recordActivity(tx, { boardId: board.id, cardId: id, actorId: actor.id, ...event });
    }
    return updated;
  });
}

export async function moveCard(
  { id: actorId }: Actor,
  id: string,
  { version, columnId, afterCardId }: { version: number; columnId: string; afterCardId: string | null },
) {
  return db.transaction(async (tx) => {
    const actor = await lockActor(tx, actorId);
    const { board, card } = await lockCard(tx, id);
    assertCanOnTeam(actor, "cards.edit", board.teamId);
    assertOpen(board);
    assertCurrent(card, version);
    assertNotArchived(card);

    const lists = await tx.select().from(columns).where(eq(columns.boardId, board.id));
    const from = lists.find((list) => list.id === card.columnId)!;
    const to = lists.find((list) => list.id === columnId && !list.archivedAt);
    if (!to) throw invalidField("columnId", "Choose an active list of this board");

    const active = await activeCards(tx, to.id);
    const index = active.findIndex((item) => item.id === id);
    const place = placeAfter(active.filter((item) => item.id !== id), afterCardId);
    if (!place) throw invalidField("afterCardId", "Choose another active card of this list");
    if (index !== -1 && (active[index - 1]?.id ?? null) === afterCardId) return card;

    const [moved] = await tx
      .update(cards)
      .set({
        columnId: to.id,
        position: await takePlace(tx, place),
        version: card.version + 1,
        completedAt: to.isDone ? (card.completedAt ?? new Date()) : null,
      })
      .where(eq(cards.id, id))
      .returning(cardColumns);
    await recordActivity(tx, {
      boardId: board.id,
      cardId: id,
      actorId: actor.id,
      type: "card.moved",
      data: { title: card.title, fromColumnId: from.id, from: from.name, toColumnId: to.id, to: to.name },
    });
    return moved;
  });
}
