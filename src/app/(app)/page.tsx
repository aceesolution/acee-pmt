import type { Metadata } from "next";
import { PageHeading } from "@/components/ui";
import { roleLabels } from "@/lib/roles";
import { requireUser } from "@/server/auth/guards";
import { listTeams } from "@/server/teams/service";

export const metadata: Metadata = { title: "Home · Team Board" };

export default async function HomePage() {
  const user = await requireUser();
  const team = user.teamId ? (await listTeams()).find((t) => t.id === user.teamId) : undefined;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <PageHeading>Welcome, {user.name}</PageHeading>
        <p className="text-sm text-muted wrap-anywhere">
          {team ? `${roleLabels[user.role]} · ${team.name}` : roleLabels[user.role]}
        </p>
      </div>
      <section className="rounded-xl border border-dashed border-line-strong bg-column/50 px-4 py-10 text-center text-sm text-muted">
        Your team boards and the cards assigned to you will appear here.
      </section>
    </div>
  );
}
