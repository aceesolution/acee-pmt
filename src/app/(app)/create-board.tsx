"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ColourPicker } from "@/components/colour-picker";
import { ErrorText, Field, SelectField, buttonClass, panelClass, secondaryButtonClass } from "@/components/ui";
import { api } from "@/lib/api-client";
import type { BoardBackground } from "@/lib/board-backgrounds";
import { useAction } from "./use-action";

type Team = { id: string; name: string };

/** `teams` are the ones this user may create boards for: at least one. */
export function CreateBoard({ teams }: { teams: Team[] }) {
  const [open, setOpen] = useState(false);
  const openButton = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);

  useEffect(() => {
    if (open || !refocus.current) return;
    openButton.current?.focus();
    refocus.current = false;
  }, [open]);

  if (!open) {
    return (
      <button ref={openButton} type="button" className={buttonClass} onClick={() => setOpen(true)}>
        Create board
      </button>
    );
  }
  return (
    <CreateBoardForm
      teams={teams}
      onCancel={() => {
        refocus.current = true;
        setOpen(false);
      }}
    />
  );
}

function CreateBoardForm({ teams, onCancel }: { teams: Team[]; onCancel: () => void }) {
  const router = useRouter();
  const { run, pending, error } = useAction();
  const [name, setName] = useState("");
  const [teamId, setTeamId] = useState(teams[0].id);
  const [background, setBackground] = useState<BoardBackground>("green");

  function create(event: React.FormEvent) {
    event.preventDefault();
    let id: string;
    void run(
      async () => {
        const { board } = await api<{ board: { id: string } }>("/boards", {
          method: "POST",
          body: { teamId, name, background },
        });
        id = board.id;
      },
      `Board ${name.trim()} created`,
      () => router.push(`/boards/${id}`),
    );
  }

  return (
    <form
      aria-label="Create board"
      method="post"
      className={`${panelClass} basis-full space-y-4 p-4`}
      onSubmit={create}
    >
      <div className="flex flex-wrap gap-4">
        <div className="min-w-0 flex-1 basis-56">
          <Field
            label="Board name"
            name="name"
            required
            autoFocus
            autoComplete="off"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        {teams.length > 1 && (
          <div className="min-w-0 flex-1 basis-56">
            <SelectField label="Team" name="teamId" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
              {teams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </SelectField>
          </div>
        )}
      </div>
      <ColourPicker value={background} onChange={setBackground} />
      <ErrorText>{error}</ErrorText>
      <div className="flex gap-2">
        <button type="submit" aria-disabled={pending} aria-busy={pending} className={buttonClass}>
          Create board
        </button>
        <button type="button" disabled={pending} className={`${secondaryButtonClass} min-h-11`} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
