"use client";

import { useEffect, useRef, useState } from "react";
import { ErrorText, Field, buttonClass, secondaryButtonClass } from "@/components/ui";
import { isEscape } from "@/lib/focus";
import type { useAction } from "../../use-action";
import { changeBoard } from "./change-board";

export type Adding = {
  action: ReturnType<typeof useAction>;
  /** The list that the last card was sent to: an error is about that one. */
  columnId: string | null;
  setColumnId: (id: string) => void;
};

type Props = {
  boardId: string;
  column: { id: string; name: string };
  adding: Adding;
  /** Hidden and not removed, so that what was typed stays. */
  hidden: boolean;
  onAdded: () => void;
};

/** A button that turns into a form, which stays open for the next card. */
export function AddCard({ boardId, column, adding, hidden, onAdded }: Props) {
  const { run, pending, clearError } = adding.action;
  const error = adding.columnId === column.id ? adding.action.error : null;
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const openButton = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  const label = `Add a card to ${column.name}`;

  useEffect(() => {
    if (open || !refocus.current) return;
    openButton.current?.focus();
    refocus.current = false;
  }, [open]);

  function close() {
    if (pending) return;
    if (error) clearError();
    setTitle("");
    refocus.current = true;
    setOpen(false);
  }

  function add() {
    if (pending) return;
    adding.setColumnId(column.id);
    void run(
      async () => {
        await changeBoard(boardId, `/columns/${column.id}/cards`, { method: "POST", body: { title } });
        // The next title may already be there.
        setTitle((current) => (current === title ? "" : current));
      },
      `Card ${title.trim()} added to ${column.name}`,
      onAdded,
    );
  }

  return (
    <div hidden={hidden} className="min-h-0 overflow-y-auto px-2 pbe-2">
      {open ? (
        <form
          aria-label={label}
          method="post"
          className="space-y-3 p-1"
          onKeyDown={(event) => {
            if (isEscape(event)) close();
          }}
          onSubmit={(event) => {
            event.preventDefault();
            add();
          }}
        >
          <Field
            label="Card title"
            name="title"
            required
            autoFocus
            autoComplete="off"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <ErrorText>{error}</ErrorText>
          <div className="flex flex-wrap gap-2">
            <button type="submit" aria-disabled={pending} aria-busy={pending} className={buttonClass}>
              Add card
            </button>
            <button type="button" aria-disabled={pending} className={`${secondaryButtonClass} min-h-11`} onClick={close}>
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
          onClick={() => setOpen(true)}
        >
          Add a card
        </button>
      )}
    </div>
  );
}
