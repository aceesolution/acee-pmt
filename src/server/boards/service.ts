import { and, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { generateNKeysBetween } from "fractional-indexing";
import { byName } from "@/db/by-name";
import { db } from "@/db/client";
import { boardStars, boards, cards, columns } from "@/db/schema";
import type { BoardBackground } from "@/lib/board-backgrounds";
import { type ActivityType, recordActivity } from "@/server/activity/service";
import { lockActor } from "@/server/auth/lock-actor";
import { cardColumns } from "@/server/cards/service";
import { columnColumns } from "@/server/columns/service";
import { ApiError } from "@/server/http/errors";
import { type Actor, assertCan, assertCanOnTeam } from "@/server/permissions/permissions";
import { assertTeamExists } from "@/server/teams/service";
import { assertOpen, lockBoard } from "./lock-board";

const boardColumns = {
  id: boards.id,
  teamId: boards.teamId,
  name: boards.name,
  background: boards.background,
  closedAt: boards.closedAt,
};

/** Needs a left join of the viewer's own stars. */
const boardWithStar = { ...boardColumns, starred: sql<boolean>`${boardStars.userId} is not null` };

const starOf = (viewer: Actor) => and(eq(boardStars.boardId, boards.id), eq(boardStars.userId, viewer.id));

const DEFAULT_LISTS = ["To Do", "In Progress", "Review", "Done"];

export async function listBoards(viewer: Actor, { includeClosed }: { includeClosed: boolean }) {
  return db
    .select(boardWithStar)
    .from(boards)
    .leftJoin(boardStars, starOf(viewer))
    .where(includeClosed ? undefined : isNull(boards.closedAt))
    .orderBy(byName(boards.name), boards.id);
}

/** The board with its active lists and cards. Cards come list by list, each list from top to bottom. */
export async function getBoard(viewer: Actor, id: string) {
  // One snapshot, so that a card moved between the queries is never returned without its list.
  return db.transaction(
    async (tx) => {
      const [board] = await tx
        .select(boardWithStar)
        .from(boards)
        .leftJoin(boardStars, starOf(viewer))
        .where(eq(boards.id, id));
      if (!board) throw new ApiError("NOT_FOUND", "Board not found");

      const activeLists = and(eq(columns.boardId, id), isNull(columns.archivedAt));
      return {
        board,
        columns: await tx.select(columnColumns).from(columns).where(activeLists).orderBy(columns.position, columns.id),
        cards: await tx
          .select(cardColumns)
          .from(cards)
          .innerJoin(columns, eq(columns.id, cards.columnId))
          .where(and(activeLists, isNull(cards.archivedAt)))
          .orderBy(columns.position, columns.id, cards.position, cards.id),
      };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

/** The board's archived lists and cards, the last archived first. */
export async function getArchive(id: string) {
  return db.transaction(
    async (tx) => {
      const [board] = await tx.select({ id: boards.id }).from(boards).where(eq(boards.id, id));
      if (!board) throw new ApiError("NOT_FOUND", "Board not found");
      return {
        columns: await tx
          .select(columnColumns)
          .from(columns)
          .where(and(eq(columns.boardId, id), isNotNull(columns.archivedAt)))
          .orderBy(desc(columns.archivedAt), columns.id),
        cards: await tx
          .select(cardColumns)
          .from(cards)
          .innerJoin(columns, eq(columns.id, cards.columnId))
          .where(and(eq(columns.boardId, id), isNotNull(cards.archivedAt)))
          .orderBy(desc(cards.archivedAt), cards.id),
      };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

export async function createBoard(
  { id: actorId }: Actor,
  input: { teamId: string; name: string; background: BoardBackground },
) {
  return db.transaction(async (tx) => {
    const actor = await lockActor(tx, actorId);
    assertCanOnTeam(actor, "boards.manage", input.teamId);
    await assertTeamExists(input.teamId, tx);

    const [board] = await tx
      .insert(boards)
      .values({ ...input, createdBy: actor.id })
      .returning(boardColumns);
    const positions = generateNKeysBetween(null, null, DEFAULT_LISTS.length);
    await tx.insert(columns).values(
      DEFAULT_LISTS.map((name, i) => ({
        boardId: board.id,
        name,
        position: positions[i],
        isDone: name === "Done",
      })),
    );
    await recordActivity(tx, {
      boardId: board.id,
      actorId: actor.id,
      type: "board.created",
      data: { name: board.name },
    });
    return { ...board, starred: false };
  });
}

export async function updateBoard(
  { id: actorId }: Actor,
  id: string,
  input: { name?: string; background?: BoardBackground; closed?: boolean },
) {
  return db.transaction(async (tx) => {
    const actor = await lockActor(tx, actorId);
    const board = await lockBoard(tx, id);
    assertCanOnTeam(actor, "boards.manage", board.teamId);

    const changes: Partial<typeof boards.$inferInsert> = {};
    const events: { type: ActivityType; data?: Record<string, unknown> }[] = [];
    if (input.name !== undefined && input.name !== board.name) {
      changes.name = input.name;
      events.push({ type: "board.renamed", data: { from: board.name, to: input.name } });
    }
    if (input.background !== undefined && input.background !== board.background) {
      changes.background = input.background;
      events.push({ type: "board.background_changed", data: { from: board.background, to: input.background } });
    }
    // Closing a closed board is no change, so it keeps its first date.
    if (input.closed !== undefined && input.closed !== (board.closedAt !== null)) {
      changes.closedAt = input.closed ? new Date() : null;
      events.push({ type: input.closed ? "board.closed" : "board.reopened" });
    }

    if (events.length > 0) {
      if (input.closed !== false) assertOpen(board);
      await tx.update(boards).set(changes).where(eq(boards.id, id));
      for (const event of events) await recordActivity(tx, { boardId: id, actorId: actor.id, ...event });
    }
    const [updated] = await tx
      .select(boardWithStar)
      .from(boards)
      .leftJoin(boardStars, starOf(actor))
      .where(eq(boards.id, id));
    return updated;
  });
}

/** Stars are personal: they need no board lock, write no activity and also work on a closed board. */
export async function setBoardStar({ id: actorId }: Actor, boardId: string, starred: boolean): Promise<void> {
  await db.transaction(async (tx) => {
    const actor = await lockActor(tx, actorId);
    assertCan(actor, "boards.view");
    const [board] = await tx.select({ id: boards.id }).from(boards).where(eq(boards.id, boardId));
    if (!board) throw new ApiError("NOT_FOUND", "Board not found");

    if (starred) await tx.insert(boardStars).values({ userId: actor.id, boardId }).onConflictDoNothing();
    else await tx.delete(boardStars).where(and(eq(boardStars.userId, actor.id), eq(boardStars.boardId, boardId)));
  });
}
