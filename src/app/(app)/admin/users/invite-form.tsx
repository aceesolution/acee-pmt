"use client";

import { useState } from "react";
import { ErrorText, Field, SelectField, buttonClass, panelClass } from "@/components/ui";
import { api } from "@/lib/api-client";
import { type Role, roleLabels, roleRequiresTeam, roles } from "@/lib/roles";
import { useAction } from "../../use-action";
import { CreateTeamFirst } from "../create-team-first";

const EMPTY = { email: "", role: "member" as Role, teamId: "" };

export function InviteForm({ teams }: { teams: { id: string; name: string }[] }) {
  const { run, pending, error } = useAction();
  const [draft, setDraft] = useState(EMPTY);
  const needsTeam = roleRequiresTeam(draft.role);

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    const { email, role, teamId } = draft;
    void run(async () => {
      await api("/invites", { method: "POST", body: { email, role, teamId: teamId || null } });
      setDraft(EMPTY);
    }, `Invite sent to ${email}`);
  }

  return (
    <form aria-label="Invite someone" method="post" onSubmit={onSubmit} className={`${panelClass} space-y-4 p-4`}>
      <h2 className="text-lg font-bold">Invite someone</h2>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] items-end gap-4">
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="off"
          required
          value={draft.email}
          onChange={(e) => setDraft({ ...draft, email: e.target.value })}
        />
        <SelectField
          label="Role"
          name="role"
          value={draft.role}
          onChange={(e) => setDraft({ ...draft, role: e.target.value as Role })}
        >
          {roles.map((r) => (
            <option key={r} value={r}>
              {roleLabels[r]}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Team"
          name="teamId"
          required={needsTeam}
          value={draft.teamId}
          onChange={(e) => setDraft({ ...draft, teamId: e.target.value })}
        >
          <option value="" disabled={needsTeam}>
            {needsTeam ? "Choose a team" : "No team"}
          </option>
          {teams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </SelectField>
        <button type="submit" aria-disabled={pending} aria-busy={pending} className={buttonClass}>
          Send invite
        </button>
      </div>
      {teams.length === 0 && <CreateTeamFirst>before inviting a team lead or member.</CreateTeamFirst>}
      <ErrorText>{error}</ErrorText>
    </form>
  );
}
