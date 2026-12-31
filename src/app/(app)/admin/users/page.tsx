import type { Metadata } from "next";
import { PageHeading } from "@/components/ui";
import { formatDateTime } from "@/lib/admin-changes";
import { TypedBy } from "@/lib/typed";
import { requireAdmin } from "@/server/auth/guards";
import { listPendingInvites } from "@/server/invites/service";
import { listTeams } from "@/server/teams/service";
import { listUsers } from "@/server/users/service";
import { InviteForm } from "./invite-form";
import { PendingInvites } from "./pending-invites";
import { UsersList } from "./users-list";

export const metadata: Metadata = { title: "Users · Team Board" };

export default async function UsersPage() {
  const me = await requireAdmin();
  const [users, invites, teams] = await Promise.all([
    listUsers({ includeInactive: true }),
    listPendingInvites(),
    listTeams(),
  ]);
  const timeZone = users.find((u) => u.id === me.id)?.timeZone ?? null;

  // Only what the browser needs: field by field, never a whole row.
  return (
    <div className="space-y-8">
      <TypedBy user={me.id} />
      <PageHeading>Users</PageHeading>
      <InviteForm teams={teams.map(({ id, name }) => ({ id, name }))} />
      <PendingInvites
        invites={invites.map((invite) => ({
          id: invite.id,
          email: invite.email,
          role: invite.role,
          teamName: teams.find((t) => t.id === invite.teamId)?.name ?? null,
          expired: invite.expired,
          expires: formatDateTime(invite.expiresAt, timeZone),
        }))}
      />
      <UsersList
        users={users.map(({ id, name, email, role, teamId, active }) => ({ id, name, email, role, teamId, active }))}
        teams={teams.map(({ id, name }) => ({ id, name }))}
        currentUserId={me.id}
      />
    </div>
  );
}
