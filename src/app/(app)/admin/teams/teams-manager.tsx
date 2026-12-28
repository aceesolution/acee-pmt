"use client";

import { useEffect, useRef, useState } from "react";
import { ErrorText, Field, buttonClass, panelClass, secondaryButtonClass } from "@/components/ui";
import { api } from "@/lib/api-client";
import { useAction } from "../../use-action";

type Team = { id: string; name: string };

export function TeamsManager({ teams }: { teams: Team[] }) {
  return (
    <div className="space-y-6">
      <CreateTeam />
      {teams.length === 0 ? (
        <p className="text-sm text-muted">No teams yet.</p>
      ) : (
        <ul className={`${panelClass} divide-y divide-line`}>
          {teams.map((team) => (
            <TeamRow key={team.id} team={team} />
          ))}
        </ul>
      )}
    </div>
  );
}

function CreateTeam() {
  const { run, pending, error } = useAction();
  const [name, setName] = useState("");

  return (
    <form
      aria-label="Create team"
      method="post"
      className={`${panelClass} space-y-3 p-4`}
      onSubmit={(event) => {
        event.preventDefault();
        void run(async () => {
          await api("/teams", { method: "POST", body: { name } });
          setName("");
        }, `Team ${name.trim()} created`);
      }}
    >
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1 basis-56">
          <Field label="New team name" name="name" required value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <button type="submit" aria-disabled={pending} aria-busy={pending} className={buttonClass}>
          Create team
        </button>
      </div>
      <ErrorText>{error}</ErrorText>
    </form>
  );
}

function TeamRow({ team }: { team: Team }) {
  const { run, pending, error, clearError } = useAction();
  const [editing, setEditing] = useState<{ from: string; name: string } | null>(null);
  const renameButton = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);

  useEffect(() => {
    if (editing || pending || !refocus.current) return;
    renameButton.current?.focus();
    refocus.current = false;
  }, [editing, pending]);

  function save(event: React.FormEvent) {
    event.preventDefault();
    if (!editing) return;
    const { from, name } = editing;
    if (name.trim() === from) {
      clearError();
      return setEditing(null);
    }
    void run(
      () => api(`/teams/${team.id}`, { method: "PATCH", body: { name } }),
      `Team renamed to ${name.trim()}`,
      () => setEditing(null),
    );
  }

  return (
    <li className="space-y-2 px-4 py-3 text-sm">
      {editing ? (
        <form method="post" className="flex flex-wrap items-end gap-3" onSubmit={save}>
          <div className="min-w-0 flex-1 basis-56">
            <Field
              label={`New name for ${editing.from}`}
              name="name"
              required
              autoFocus
              value={editing.name}
              onChange={(e) => setEditing({ ...editing, name: e.target.value })}
            />
          </div>
          <div className="flex gap-2">
            <button type="submit" aria-disabled={pending} aria-busy={pending} className={buttonClass}>
              Save
            </button>
            <button
              type="button"
              disabled={pending}
              className={`${secondaryButtonClass} min-h-11`}
              onClick={() => {
                clearError();
                setEditing(null);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <span className="min-w-0 text-base font-semibold wrap-anywhere">{team.name}</span>
          <button
            ref={renameButton}
            type="button"
            disabled={pending}
            className={secondaryButtonClass}
            aria-label={`Rename ${team.name}`}
            onClick={() => {
              clearError();
              refocus.current = true;
              setEditing({ from: team.name, name: team.name });
            }}
          >
            Rename
          </button>
        </div>
      )}
      <ErrorText>{error}</ErrorText>
    </li>
  );
}
