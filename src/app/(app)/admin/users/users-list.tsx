"use client";

import { useEffect, useRef, useState } from "react";
import { ErrorText, SelectField, buttonClass, panelClass, secondaryButtonClass } from "@/components/ui";
import { type Confirmation, type UserPatch, userChanges, userConfirmation } from "@/lib/admin-changes";
import { api } from "@/lib/api-client";
import { type Role, roleLabels, roleRequiresTeam, roles } from "@/lib/roles";
import { useAction } from "../../use-action";
import { CreateTeamFirst } from "../create-team-first";
import { ConfirmDialog } from "./confirm-dialog";

type User = { id: string; name: string; email: string; role: Role; teamId: string | null; active: boolean };
type Team = { id: string; name: string };

// Cards when narrow; from @3xl one table-like grid whose rows share the columns.
const rowClass = "gap-x-4 gap-y-2 px-4 py-3 @3xl:col-span-full @3xl:grid @3xl:grid-cols-subgrid @3xl:items-center";

export function UsersList({ users, teams, currentUserId }: { users: User[]; teams: Team[]; currentUserId: string }) {
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-bold">People</h2>
      <div className="@container">
        <div
          className={`${panelClass} overflow-clip text-sm @3xl:grid @3xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto_auto]`}
        >
          <div aria-hidden="true" className={`${rowClass} hidden border-be border-line bg-column/60 font-semibold`}>
            <span>Name</span>
            <span>Role</span>
            <span>Team</span>
            <span>Status</span>
          </div>
          <ul className="divide-y divide-line @3xl:col-span-full @3xl:grid @3xl:grid-cols-subgrid">
            {users.map((user) => (
              <UserRow key={user.id} user={user} teams={teams} isSelf={user.id === currentUserId} />
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

type Asking = { patch: UserPatch; confirmation: Confirmation; success: string };

function UserRow({ user, teams, isSelf }: { user: User; teams: Team[]; isSelf: boolean }) {
  const { run, pending, error, clearError } = useAction();
  // The values the edit started from, so only what the admin changed is sent.
  const [editing, setEditing] = useState<User | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const activeButton = useRef<HTMLButtonElement>(null);
  const focusNext = useRef<"edit" | "active" | null>(null);

  // Back to the button that was used, once it is on screen and enabled again.
  useEffect(() => {
    if (editing || asking || pending || !focusNext.current) return;
    (focusNext.current === "edit" ? editButton : activeButton).current?.focus();
    focusNext.current = null;
  }, [editing, asking, pending]);

  function close() {
    setAsking(null);
    setEditing(null);
  }

  function send(patch: UserPatch, success: string) {
    void run(() => api(`/users/${user.id}`, { method: "PATCH", body: patch }), success, close);
  }

  /** Sends the patch, after asking if it is hard to take back. */
  function submit(patch: UserPatch, success: string) {
    const confirmation = userConfirmation(user, patch);
    clearError();
    if (confirmation) setAsking({ patch, confirmation, success });
    else send(patch, success);
  }

  function toggleActive() {
    focusNext.current = "active";
    if (user.active) return submit({ active: false }, `${user.name} deactivated`);
    const note = user.role === "admin" ? ". Invites cancelled earlier stay cancelled." : "";
    submit({ active: true }, `${user.name} reactivated${note}`);
  }

  const teamName = teams.find((t) => t.id === user.teamId)?.name;

  return (
    <li className={`${rowClass} ${user.active ? "" : "bg-board/60 text-muted"}`}>
      {editing ? (
        <EditUser
          original={editing}
          teams={teams}
          isSelf={isSelf}
          pending={pending}
          error={asking ? null : error}
          onCancel={() => {
            clearError();
            setEditing(null);
          }}
          onSave={(patch) => {
            if (patch) return submit(patch, `Saved changes to ${user.name}`);
            clearError();
            setEditing(null);
          }}
        />
      ) : (
        <>
          <div className="min-w-0">
            <p className="text-base font-semibold wrap-anywhere">
              {user.name}
              {isSelf && <span className="ms-2 rounded-md bg-column px-1.5 py-0.5 text-xs">You</span>}
            </p>
            <p className="text-muted wrap-anywhere">{user.email}</p>
          </div>
          {/* One line on a card; three columns in the grid. */}
          <div className="mbs-2 flex flex-wrap gap-x-3 gap-y-1 @3xl:contents">
            <p>{roleLabels[user.role]}</p>
            <p className="min-w-0 wrap-anywhere">{teamName ?? <span className="text-muted">No team</span>}</p>
            <p className={user.active ? "" : "font-semibold"}>{user.active ? "Active" : "Deactivated"}</p>
          </div>
          <div className="mbs-3 flex flex-wrap gap-2 @3xl:mbs-0 @3xl:justify-end">
            <button
              ref={editButton}
              type="button"
              disabled={pending}
              className={secondaryButtonClass}
              aria-label={`Edit ${user.name}`}
              onClick={() => {
                clearError();
                focusNext.current = "edit";
                setEditing(user);
              }}
            >
              Edit
            </button>
            {!isSelf && (
              <button
                ref={activeButton}
                type="button"
                disabled={pending}
                className={`${secondaryButtonClass} min-w-28`}
                aria-label={`${user.active ? "Deactivate" : "Reactivate"} ${user.name}`}
                onClick={toggleActive}
              >
                {user.active ? "Deactivate" : "Reactivate"}
              </button>
            )}
          </div>
          {isSelf && (
            <p className="mbs-2 text-muted @3xl:col-span-full @3xl:mbs-0">
              You can&apos;t change your own role or deactivate yourself.
            </p>
          )}
          {!asking && error && (
            <div className="mbs-2 @3xl:col-span-full @3xl:mbs-0">
              <ErrorText>{error}</ErrorText>
            </div>
          )}
        </>
      )}
      {asking && (
        <ConfirmDialog
          confirmation={asking.confirmation}
          pending={pending}
          error={error}
          onConfirm={() => send(asking.patch, asking.success)}
          onCancel={() => {
            clearError();
            setAsking(null);
          }}
        />
      )}
    </li>
  );
}

type EditProps = {
  original: User;
  teams: Team[];
  isSelf: boolean;
  pending: boolean;
  error: string | null;
  onSave: (patch: UserPatch | null) => void;
  onCancel: () => void;
};

/** Role and team together, because the API refuses a role that needs a team without one. */
function EditUser({ original, teams, isSelf, pending, error, onSave, onCancel }: EditProps) {
  const [role, setRole] = useState(original.role);
  const [teamId, setTeamId] = useState(original.teamId ?? "");
  const needsTeam = roleRequiresTeam(role);

  return (
    <form
      aria-label={`Edit ${original.name}`}
      method="post"
      className="space-y-3 @3xl:col-span-full"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(userChanges(original, { role, teamId }));
      }}
    >
      <div>
        <p className="text-base font-semibold wrap-anywhere">{original.name}</p>
        <p className="text-muted wrap-anywhere">{original.email}</p>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] items-end gap-3">
        <SelectField
          label="Role"
          name="role"
          value={role}
          disabled={isSelf}
          autoFocus={!isSelf}
          onChange={(e) => setRole(e.target.value as Role)}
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
          value={teamId}
          required={needsTeam}
          autoFocus={isSelf}
          onChange={(e) => setTeamId(e.target.value)}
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
        <div className="flex gap-2">
          <button type="submit" aria-disabled={pending} aria-busy={pending} className={buttonClass}>
            Save
          </button>
          <button type="button" disabled={pending} className={`${secondaryButtonClass} min-h-11`} onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
      {isSelf && <p className="text-muted">You can&apos;t change your own role or deactivate yourself.</p>}
      {needsTeam && teams.length === 0 && <CreateTeamFirst>before choosing this role.</CreateTeamFirst>}
      <ErrorText>{error}</ErrorText>
    </form>
  );
}
