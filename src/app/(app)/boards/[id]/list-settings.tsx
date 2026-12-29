"use client";

import { useRef, useState } from "react";
import { ErrorText, Field, buttonClass, secondaryButtonClass } from "@/components/ui";
import { api } from "@/lib/api-client";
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
  const path = `/columns/${column.id}`;

  /** Only what was changed here, so that someone else's change to the other field stays. */
  const changes = {
    ...(name.trim() !== from.name && { name }),
    ...(limit !== from.limit && { wipLimit: limit === "" ? null : Number(limit) }),
  };
  const changed = Object.keys(changes).length > 0;
  const patch = (body: object) => api(path, { method: "PATCH", body });

  /** The other buttons save the fields too, so they need the same check as Save. */
  const isValid = () => form.current?.reportValidity() ?? false;

  return (
    <form
      ref={form}
      aria-label={`Settings for ${from.name}`}
      method="post"
      className="min-h-0 space-y-3 overflow-y-auto border-y border-line bg-card p-3"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !pending) onClose();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (changed) void run(() => patch(changes), "List settings saved", onClose);
        else if (!pending) onClose();
      }}
    >
      <Field
        label="List name"
        name="name"
        required
        autoFocus
        autoComplete="off"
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
              if (!isValid()) return;
              void run(
                async () => {
                  if (changed) await patch(changes);
                  await api(`${path}/make-done`, { method: "POST" });
                },
                `${name.trim()} is now the Done list`,
                onClose,
              );
            }}
          >
            Make this the Done list
          </button>
          <button
            type="button"
            aria-disabled={pending}
            className={secondaryButtonClass}
            onClick={() => {
              if (isValid()) void run(() => patch({ ...changes, archived: true }), `${name.trim()} archived`);
            }}
          >
            Archive list
          </button>
        </div>
      )}
    </form>
  );
}
