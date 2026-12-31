import type { Metadata } from "next";
import { PageHeading } from "@/components/ui";
import { TypedBy } from "@/lib/typed";
import { requireAdmin } from "@/server/auth/guards";
import { listProjects } from "@/server/projects/service";
import { listTeams } from "@/server/teams/service";
import { listUsers } from "@/server/users/service";
import { ProjectsManager } from "./projects-manager";

export const metadata: Metadata = { title: "Projects · Team Board" };

export default async function ProjectsPage() {
  const me = await requireAdmin();
  const [projects, teams, users] = await Promise.all([
    listProjects({ includeArchived: true }),
    listTeams(),
    listUsers({ includeInactive: true }),
  ]);
  // Deactivated people are needed only where they are still someone's default assignee.
  const assigned = new Set(projects.map((p) => p.defaultAssigneeId));

  return (
    <div className="space-y-6">
      <TypedBy user={me.id} />
      <PageHeading>Projects</PageHeading>
      <ProjectsManager
        projects={projects.map((p) => ({
          id: p.id,
          name: p.name,
          clientName: p.clientName,
          teamId: p.teamId,
          defaultAssigneeId: p.defaultAssigneeId,
          archived: p.archivedAt !== null,
        }))}
        teams={teams.map(({ id, name }) => ({ id, name }))}
        people={users
          .filter((u) => u.active || assigned.has(u.id))
          .map(({ id, name, active }) => ({ id, name, active }))}
      />
    </div>
  );
}
