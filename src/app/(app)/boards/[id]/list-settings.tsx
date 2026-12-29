"use client";

import { useEffect, useRef, useState } from "react";
import { ErrorText, Field, buttonClass, secondaryButtonClass } from "@/components/ui";
import { ApiClientError, api } from "@/lib/api-client";
import { focusIsLost } from "@/lib/focus";
import type { useAction } from "../../use-action";
import type { Column } from "./list";

type Props = { column: Column; action: ReturnType<typeof useAction>; onClose: () => void };

export function ListSettings({ column, action, onClose }: Props) {
  const { run, pending, error } = action;
  const form = useRef<HTMLFormElement>(null);
  // What the form opened with: the list itself can change while the form is open.
  const [from] = useState({ name: column.name, limit: column.wipLimit?.toString() ?? "" });
  const [name, setName] = useState(from.name);
  const [limit, setLimit] = useState(from.limit);
  // An answer can get lost after the change was saved, so what was sent is sent again until it is refused.
  const [sent, setSent] = useState<object>({});
  const path = `/columns/${column.id}`;

  /** Only what was changed here, so that someone else's change to the other field stays. */
  const changes = {
    ...((name.trim() !== from.name || "name" in sent) && { name }),
    ...((limit !== from.limit || "wipLimit" in sent) && { wipLimit: limit === "" ? null : Number(limit) }),
  };
  const changed = Object.keys(changes).length > 0;

  // The button that made this the Done list is gone, and it had the focus.
  useEffect(() => {
    if (column.isDone && focusIsLost()) form.current?.querySelector("input")?.focus();
  }, [column.isDone]);

  async function patch(body: object) {
    setSent({ ...sent, ...body });
    try {
      return await api<{ column: { archivedAt: string | null } }>(path, { method: "PATCH", body });
    } catch (err) {
      if (err instanceof ApiClientError && err.code !== "INTERNAL") setSent(sent); // Nothing was saved.
      throw err;
    }
  }

  async function save() {
    const saved = await patch(changes);
    // The API also changes archived lists, but this one is about to disappear from the board.
    if (saved.column.archivedAt) {
      throw new ApiClientError("CONFLICT", "Your change was saved, but someone else archived this list.", {});
    }
  }

  /** Leaves the fields alone: two requests could save one half and fail on the other. */
  const makeDone = () => api(`${path}/make-done`, { method: "POST" });

  return (
    <form
      ref={form}
      aria-label={`Settings for ${from.name}`}
      method="post"
      className="min-h-0 space-y-3 overflow-y-auto rounded-b-xl border-bs border-line bg-card p-3"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.nativeEvent.isComposing && !pending) onClose();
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
