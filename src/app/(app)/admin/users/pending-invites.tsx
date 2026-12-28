"use client";

import { ErrorText, panelClass, secondaryButtonClass } from "@/components/ui";
import { api } from "@/lib/api-client";
import { type Role, roleLabels } from "@/lib/roles";
import { useAction } from "../../use-action";

type Invite = {
  id: string;
  email: string;
  role: Role;
  teamName: string | null;
  expired: boolean;
  expires: string;
};

export function PendingInvites({ invites }: { invites: Invite[] }) {
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-bold">Pending invites</h2>
      {invites.length === 0 ? (
        <p className="text-sm text-muted">No pending invites.</p>
      ) : (
        <>
          <ul className={`${panelClass} divide-y divide-line`}>
            {invites.map((invite) => (
              <InviteRow key={invite.id} invite={invite} />
            ))}
          </ul>
          <p className="text-sm text-muted">To resend an invite, invite the same email again.</p>
        </>
      )}
    </section>
  );
}

function InviteRow({ invite }: { invite: Invite }) {
  const { run, pending, error } = useAction();

  return (
    <li className="space-y-2 px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-60">
          <p className="font-semibold wrap-anywhere">{invite.email}</p>
          <p className="text-muted wrap-anywhere">
            {invite.teamName ? `${roleLabels[invite.role]} · ${invite.teamName}` : roleLabels[invite.role]}
          </p>
        </div>
        <p className={`tabular-nums ${invite.expired ? "font-semibold text-danger" : "text-muted"}`}>
          {invite.expired ? "Expired" : "Expires"} {invite.expires}
        </p>
        <button
          type="button"
          disabled={pending}
          className={secondaryButtonClass}
          aria-label={`Revoke invite for ${invite.email}`}
          onClick={() => run(() => api(`/invites/${invite.id}`, { method: "DELETE" }), `Invite for ${invite.email} revoked`)}
        >
          Revoke
        </button>
      </div>
      <ErrorText>{error}</ErrorText>
    </li>
  );
}
