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
      {columns.length === 0 ? (
        <p className="px-4 text-sm sm:px-6">This board has no lists.</p>
      ) : (
        <div
          role="group"
          aria-label="Lists"
          tabIndex={0}
          // The smallest height keeps a list usable on a phone held sideways: there the page scrolls too.
          // Relative, so that the visually hidden text inside scrolls with it and does not widen the page.
          className="relative flex min-h-64 flex-1 items-start gap-3 overflow-x-auto overscroll-x-contain px-4 pbe-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink sm:px-6"
        >
          {columns.map((column) => (
            <List key={column.id} column={column} cards={cards.filter((card) => card.columnId === column.id)} />
          ))}
        </div>
      )}
    </div>
  );
}

type ListProps = { column: { id: string; name: string }; cards: { id: string; title: string }[] };

function List({ column, cards }: ListProps) {
  return (
    <section
      aria-labelledby={`list-${column.id}`}
      className="flex max-h-full w-[min(18rem,82vw)] shrink-0 flex-col rounded-xl bg-[color-mix(in_oklab,var(--tone)_6%,var(--color-card))]"
    >
      <div className="flex items-baseline justify-between gap-3 px-3 py-2.5">
        <h2 id={`list-${column.id}`} className="min-w-0 text-base font-bold wrap-anywhere">
          {column.name}
        </h2>
        <span className="text-sm text-muted tabular-nums">
          {cards.length}
          <span className="sr-only">{cards.length === 1 ? " card" : " cards"}</span>
        </span>
      </div>
      {cards.length === 0 ? (
        <p className="px-3 pbe-3 text-sm text-muted">No cards yet.</p>
      ) : (
        <ul
          aria-labelledby={`list-${column.id}`}
          // Safari does not let the keyboard reach a scrolling element by itself.
          tabIndex={0}
          className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-y-contain rounded-b-xl px-2 pbe-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink"
        >
          {cards.map((card) => (
            <li key={card.id} className="rounded-lg border border-line bg-card px-3 py-2 text-sm wrap-anywhere">
              {card.title}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
