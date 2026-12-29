import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { boardTone } from "@/components/board-tone";
import { PageHeading } from "@/components/ui";
import { requireUser } from "@/server/auth/guards";
import { getBoard } from "@/server/boards/service";
import { ApiError } from "@/server/http/errors";
import { idSchema } from "@/server/http/id-schema";
import { assertCan, canOnTeam } from "@/server/permissions/permissions";
import { listTeams } from "@/server/teams/service";
import { BoardMenu } from "./board-menu";
import { Lists } from "./lists";

// Read once per render, for the title and the page.
const loadBoard = cache(async (rawId: string) => {
  const user = await requireUser();
  assertCan(user, "boards.view");
  const id = idSchema.safeParse(rawId);
  if (!id.success) notFound();
  try {
    return { user, ...(await getBoard(user, id.data)) };
  } catch (err) {
    if (err instanceof ApiError && err.code === "NOT_FOUND") notFound();
    throw err;
  }
});

export async function generateMetadata({ params }: PageProps<"/boards/[id]">): Promise<Metadata> {
  const { board } = await loadBoard((await params).id);
  return { title: `${board.name} · Team Board` };
}

export default async function BoardPage({ params }: PageProps<"/boards/[id]">) {
  const { user, board, columns, cards } = await loadBoard((await params).id);
  const team = (await listTeams()).find((t) => t.id === board.teamId);

  return (
    // data-wide: the layout gives this page the whole screen.
    <div
      data-wide
      className={`${boardTone[board.background]} flex min-h-0 flex-1 flex-col bg-[color-mix(in_oklab,var(--tone)_16%,var(--color-board))]`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="min-w-0">
          <PageHeading>{board.name}</PageHeading>
          <p className="text-sm wrap-anywhere">
            {team?.name}
            {board.closedAt && <strong> · This board is closed</strong>}
          </p>
        </div>
        <BoardMenu
          board={{
            id: board.id,
            name: board.name,
            background: board.background,
            closed: board.closedAt !== null,
            starred: board.starred,
          }}
          canManage={canOnTeam(user, "boards.manage", board.teamId)}
        />
      </div>
      <Lists
        boardId={board.id}
        columns={columns.map(({ id, name, isDone, wipLimit }) => ({ id, name, isDone, wipLimit }))}
        cards={cards.map(({ id, columnId, title }) => ({ id, columnId, title }))}
        canManage={!board.closedAt && canOnTeam(user, "lists.manage", board.teamId)}
        canAdd={!board.closedAt && canOnTeam(user, "cards.create", board.teamId)}
      />
    </div>
  );
}
