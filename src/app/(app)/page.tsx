import type { Metadata } from "next";
import Link from "next/link";
import { boardTone } from "@/components/board-tone";
import { PageHeading } from "@/components/ui";
import { groupBoards } from "@/lib/board-groups";
import { roleLabels } from "@/lib/roles";
import { TypedBy } from "@/lib/typed";
import { requireUser } from "@/server/auth/guards";
import { listBoards } from "@/server/boards/service";
import { assertCan, canOnTeam } from "@/server/permissions/permissions";
import { listTeams } from "@/server/teams/service";
import { CreateTeamFirst } from "./admin/create-team-first";
import { CreateBoard } from "./create-board";

export const metadata: Metadata = { title: "Home · Team Board" };

export default async function HomePage() {
  const user = await requireUser();
  assertCan(user, "boards.view");
  const [teams, boards] = await Promise.all([listTeams(), listBoards(user, { includeClosed: true })]);
  const teamName = (id: string | null) => teams.find((t) => t.id === id)?.name;
  const team = teamName(user.teamId);
  const manageable = teams.filter((t) => canOnTeam(user, "boards.manage", t.id)).map(({ id, name }) => ({ id, name }));

  return (
    <div className="space-y-8">
      <TypedBy user={user.id} />
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <PageHeading>Welcome, {user.name}</PageHeading>
          <p className="text-sm text-muted wrap-anywhere">
            {team ? `${roleLabels[user.role]} · ${team}` : roleLabels[user.role]}
          </p>
        </div>
        {manageable.length > 0 && <CreateBoard teams={manageable} />}
      </div>
      {user.role === "admin" && teams.length === 0 && (
        <CreateTeamFirst>before creating a board.</CreateTeamFirst>
      )}
      {teams.length > 0 && boards.every((board) => board.closedAt) && (
        <p className="rounded-xl border border-dashed border-line-strong bg-column/50 px-4 py-10 text-center text-sm text-muted">
          {boards.length > 0 ? "No open boards." : "No boards yet."}{" "}
          {manageable.length > 0 ? "Create one." : "Your team lead or an admin can create one."}
        </p>
      )}
      {groupBoards(boards, user.teamId).map((group) => (
        <section key={group.title} aria-label={group.title} className="space-y-3">
          <h2 className="text-lg font-bold tracking-tight">{group.title}</h2>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,14rem),1fr))] gap-3">
            {group.boards.map((board) => (
              <li key={board.id} className="flex">
                <Link
                  href={`/boards/${board.id}`}
                  className={`${boardTone[board.background]} flex min-h-24 w-full flex-col justify-between gap-3 rounded-xl bg-(--tone) p-3 text-card hover:bg-[color-mix(in_oklab,var(--tone)_88%,black)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink active:translate-y-px`}
                >
                  <span className="font-display text-lg/snug font-bold wrap-anywhere">{board.name}</span>
                  <span className="text-sm wrap-anywhere">{teamName(board.teamId)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
