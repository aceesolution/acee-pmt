import { and, eq, isNull, sql } from "drizzle-orm";
import { generateNKeysBetween } from "fractional-indexing";
import { byName } from "@/db/by-name";
import { db } from "@/db/client";
import { boardStars, boards, cards, columns } from "@/db/schema";
import type { BoardBackground } from "@/lib/board-backgrounds";
import { recordActivity } from "@/server/activity/service";
import { lockActor } from "@/server/auth/lock-actor";
import { ApiError } from "@/server/http/errors";
import { type Actor, assertCanOnTeam } from "@/server/permissions/permissions";
import { assertTeamExists } from "@/server/teams/service";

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

const columnColumns = {
  id: columns.id,
  boardId: columns.boardId,
  name: columns.name,
  isDone: columns.isDone,
  wipLimit: columns.wipLimit,
  archivedAt: columns.archivedAt,
};

const cardColumns = {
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
