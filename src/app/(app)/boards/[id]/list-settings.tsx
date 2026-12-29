"use client";

import { useEffect, useRef, useState } from "react";
import { ErrorText, Field, buttonClass, secondaryButtonClass } from "@/components/ui";
import { ApiClientError } from "@/lib/api-client";
import { focusIsLost, isEscape } from "@/lib/focus";
import type { useAction } from "../../use-action";
import { changeBoard } from "./change-board";
import type { Column } from "./list";

type Props = { boardId: string; column: Column; action: ReturnType<typeof useAction>; onClose: () => void };

const plainName = (text: string) => text.trim();
/** 05 and 5.0 are 5. */
const plainLimit = (text: string) => text && String(Number(text));

/** What is typed in a field. Until that is a change, the field follows someone else's change to `saved`. */
function useDraft(saved: string, plain: (text: string) => string) {
  const [draft, setDraft] = useState<string | null>(null);
  const [before, setBefore] = useState(saved);
  if (saved !== before) {
    setBefore(saved);
    // Typed, but the same as the old value, or as the new one: saved after all, though its answer got lost.
    if (draft !== null && [before, saved].includes(plain(draft))) setDraft(null);
  }
  const set = (value: string) => setDraft(value === saved ? null : value);
  return [draft ?? saved, set, draft !== null && plain(draft) !== saved] as const;
}

export function ListSettings({ boardId, column, action, onClose }: Props) {
  const { run, pending, error } = action;
  const form = useRef<HTMLFormElement>(null);
  const [name, setName, nameChanged] = useDraft(column.name, plainName);
  const [limit, setLimit, limitChanged] = useDraft(column.wipLimit?.toString() ?? "", plainLimit);
  const path = `/columns/${column.id}`;

  /** Only what was changed here, so that someone else's change to the other field stays. */
  const changes = {
    ...(nameChanged && { name }),
    ...(limitChanged && { wipLimit: limit === "" ? null : Number(limit) }),
  };
  const changed = Object.keys(changes).length > 0;

  // The button that made this the Done list is gone, and it had the focus.
  useEffect(() => {
    if (column.isDone && focusIsLost()) form.current?.querySelector("input")?.focus();
  }, [column.isDone]);

  const patch = (body: object) =>
    changeBoard<{ column: { archivedAt: string | null } }>(boardId, path, { method: "PATCH", body });

  async function save() {
    const saved = await patch(changes);
    // The API also changes archived lists, but this one is about to disappear from the board.
    if (saved.column.archivedAt) {
      throw new ApiClientError("CONFLICT", "Your change was saved, but this list is archived now.", {});
    }
  }

  /** Leaves the fields alone: two requests could save one half and fail on the other. */
  const makeDone = () => changeBoard(boardId, `${path}/make-done`, { method: "POST" });

  return (
    <form
      ref={form}
      aria-label={`Settings for ${column.name}`}
      method="post"
      className="min-h-0 space-y-3 overflow-y-auto rounded-b-xl border-bs border-line bg-card p-3"
      onKeyDown={(event) => {
        if (isEscape(event) && !pending) onClose();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (changed) void run(save, "List settings saved", onClose);
        else if (!pending) onClose();
      }}
    >
      <Field
        label="List name"
        name="name"
        required
        autoFocus
        autoComplete="off"
        readOnly={pending}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <Field
        label="Card limit"
        name="limit"
        type="number"
        min={1}
        max={999}
        hint="Shows a warning when the list has more cards. Empty means no limit."
        readOnly={pending}
        value={limit}
        onChange={(e) => setLimit(e.target.value)}
      />
      <ErrorText>{error}</ErrorText>
      <div className="flex flex-wrap gap-2">
        <button type="submit" aria-disabled={pending} aria-busy={pending} className={buttonClass}>
          Save
        </button>
        <button
          type="button"
          aria-disabled={pending}
          className={`${secondaryButtonClass} min-h-11`}
          onClick={() => {
            if (!pending) onClose();
          }}
        >
          Cancel
        </button>
      </div>
      {column.isDone ? (
        <p className="text-sm text-muted">
          Cards in this list count as done. To archive it, make another list the Done list first.
        </p>
      ) : (
        <div className="flex flex-wrap gap-2 border-bs border-line pbs-3">
          <button
            type="button"
            aria-disabled={pending}
            className={secondaryButtonClass}
            onClick={() => {
              void run(makeDone, `${column.name} is now the Done list`, changed ? undefined : onClose);
            }}
          >
            Make this the Done list
          </button>
          <button
            type="button"
            aria-disabled={pending}
            className={secondaryButtonClass}
            onClick={() => {
              // Saves the fields too, so they need the same check as Save.
              if (!form.current?.reportValidity()) return;
              void run(() => patch({ ...changes, archived: true }), `${name.trim()} archived`);
            }}
          >
            Archive list
          </button>
        </div>
      )}
    </form>
  );
}
