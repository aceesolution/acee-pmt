"use client";

import { useEffect, useRef } from "react";
import { ErrorText, Field, buttonClass, secondaryButtonClass } from "@/components/ui";
import { isEscape } from "@/lib/focus";
import type { useCardDrafts } from "./use-card-drafts";

type Props = {
  column: { id: string; name: string };
  adding: ReturnType<typeof useCardDrafts>;
  onAdded: () => void;
};

/** A button that turns into a form, which stays open for the next card. */
export function AddCard({ column, adding, onAdded }: Props) {
  const draft = adding.drafts[column.id];
  const open = draft !== undefined;
  const sending = adding.sendingTo === column.id;
  const openButton = useRef<HTMLButtonElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  // Only after a click: the form also comes back by itself, when the list is expanded or the board reopened.
  const moveFocus = useRef(false);
  const label = `Add a card to ${column.name}`;

  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    (open ? titleInput : openButton).current?.focus();
  }, [open]);

  function close() {
    if (sending) return;
    moveFocus.current = true;
    adding.close(column.id);
  }

  return (
    <div className="min-h-0 overflow-y-auto px-2 pbe-2">
      {draft ? (
        <form
          aria-label={label}
          method="post"
          className="space-y-3 p-1"
          onKeyDown={(event) => {
            if (isEscape(event)) close();
          }}
          onSubmit={(event) => {
            event.preventDefault();
            adding.send(column, onAdded);
          }}
        >
          <Field
            label="Card title"
            name="title"
            required
            ref={titleInput}
            autoComplete="off"
            value={draft.title}
            onChange={(e) => adding.setTitle(column.id, e.target.value)}
          />
          <ErrorText>{draft.error}</ErrorText>
          <div className="flex flex-wrap gap-2">
            <button type="submit" aria-disabled={adding.pending} aria-busy={sending} className={buttonClass}>
              Add card
            </button>
            <button type="button" aria-disabled={sending} className={`${secondaryButtonClass} min-h-11`} onClick={close}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <button
          ref={openButton}
          type="button"
          aria-label={label}
          className={`${secondaryButtonClass} w-full border-transparent bg-transparent`}
          onClick={() => {
            moveFocus.current = true;
            adding.open(column);
          }}
        >
          Add a card
        </button>
      )}
    </div>
  );
}
