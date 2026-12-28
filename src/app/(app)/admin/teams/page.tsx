import type { Metadata } from "next";
import { PageHeading } from "@/components/ui";
import { requireAdmin } from "@/server/auth/guards";
import { listTeams } from "@/server/teams/service";
import { TeamsManager } from "./teams-manager";

export const metadata: Metadata = { title: "Teams · Team Board" };

export default async function TeamsPage() {
  await requireAdmin();
  const teams = await listTeams();
  return (
    <div className="space-y-6">
      <PageHeading>Teams</PageHeading>
      <TeamsManager teams={teams.map(({ id, name }) => ({ id, name }))} />
    </div>
  );
}
