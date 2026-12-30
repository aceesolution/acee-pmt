import type { Metadata } from "next";
import { PageHeading } from "@/components/ui";
import { TypedBy } from "@/lib/typed";
import { requireAdmin } from "@/server/auth/guards";
import { listTeams } from "@/server/teams/service";
import { TeamsManager } from "./teams-manager";

export const metadata: Metadata = { title: "Teams · Team Board" };

export default async function TeamsPage() {
  const me = await requireAdmin();
  const teams = await listTeams();
  return (
    <div className="space-y-6">
      <TypedBy user={me.id} />
      <PageHeading>Teams</PageHeading>
      <TeamsManager teams={teams.map(({ id, name }) => ({ id, name }))} />
    </div>
  );
}
