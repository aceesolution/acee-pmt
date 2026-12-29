import { and, eq, isNull, sql } from "drizzle-orm";
import { generateNKeysBetween } from "fractional-indexing";
import { byName } from "@/db/by-name";
import { db } from "@/db/client";
import { boardStars, boards, columns } from "@/db/schema";
import type { BoardBackground } from "@/lib/board-backgrounds";
import { recordActivity } from "@/server/activity/service";
import { lockActor } from "@/server/auth/lock-actor";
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

const DEFAULT_LISTS = ["To Do", "In Progress", "Review", "Done"];

export async function listBoards(viewer: Actor, { includeClosed }: { includeClosed: boolean }) {
  return db
    .select(boardWithStar)
    .from(boards)
    .leftJoin(boardStars, starOf(viewer))
    .where(includeClosed ? undefined : isNull(boards.closedAt))
    .orderBy(byName(boards.name), boards.id);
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
