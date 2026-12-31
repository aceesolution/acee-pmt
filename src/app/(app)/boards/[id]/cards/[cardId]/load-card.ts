import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { requireUser } from "@/server/auth/guards";
import { getCard } from "@/server/cards/service";
import { ApiError } from "@/server/http/errors";
import { idSchema } from "@/server/http/id-schema";
import { listProjects } from "@/server/projects/service";
import { loadBoard } from "../../load-board";

async function findCard(id: string) {
  try {
    return await getCard(id);
  } catch (err) {
    if (err instanceof ApiError && err.code === "NOT_FOUND") notFound();
    throw err;
  }
}

/** What the card's page and its pop-up show. Checks that this person may see it. */
export const loadCard = cache(async (rawBoardId: string, rawCardId: string) => {
  await requireUser();
  const boardId = idSchema.safeParse(rawBoardId);
  const cardId = idSchema.safeParse(rawCardId);
  if (!boardId.success || !cardId.success) notFound();
  if (boardId.data !== rawBoardId || cardId.data !== rawCardId) redirect(`/boards/${boardId.data}/cards/${cardId.data}`);
  const { board, columns } = await loadBoard(boardId.data);
  const card = await findCard(cardId.data);
  if (card.boardId !== board.id) notFound();

  const projects = await listProjects({ includeArchived: true });
  return {
    board: { id: board.id, name: board.name, closed: board.closedAt !== null },
    card: { id: card.id, title: card.title, version: card.version, projectId: card.projectId },
    list: columns.find((column) => column.id === card.columnId)?.name ?? "Archived list",
    archived: card.archivedAt !== null,
    // An archived project can stay on a card, but not be chosen for one.
    projects: projects
      .filter((project) => !project.archivedAt || project.id === card.projectId)
      .map(({ id, name, clientName }) => ({ id, label: `${clientName} · ${name}` })),
  };
});

export type CardView = Awaited<ReturnType<typeof loadCard>>;
