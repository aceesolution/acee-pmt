"use client";

import { useEffect, useRef } from "react";
import { ErrorText, Field, buttonClass, secondaryButtonClass } from "@/components/ui";
import { ApiClientError } from "@/lib/api-client";
import { focusIsLost, isEscape } from "@/lib/focus";
import { forgetTyped } from "@/lib/typed";
import type { useAction } from "../../use-action";
import { changeBoard } from "./change-board";
import type { Column } from "./list";
import { useDraft } from "./use-draft";

type Props = {
  boardId: string;
  column: Column;
  action: ReturnType<typeof useAction>;
  autoFocus: boolean;
  onClose: () => void;
};

const plainName = (text: string) => text.trim();
/** 05 and 5.0 are 5. */
const plainLimit = (text: string) => text && String(Number(text));

export function ListSettings({ boardId, column, action, autoFocus, onClose }: Props) {
  const { run, pending, error } = action;
  const form = useRef<HTMLFormElement>(null);
  const kept = `list-settings:${boardId}:`;
  const [name, setName, nameChanged] = useDraft(`${kept}${column.id}:name`, column.name, plainName);
  const [limit, setLimit, limitChanged] = useDraft(
    `${kept}${column.id}:limit`,
    column.wipLimit?.toString() ?? "",
    plainLimit,
  );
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
    forgetTyped(kept);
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
        autoFocus={autoFocus}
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
        // The value of "5e" is "", which would mean no limit.
        onChange={(e) => {
          if (!e.target.validity.badInput) setLimit(e.target.value);
        }}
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
