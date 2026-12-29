"use client";

import { useEffect, useRef, useState } from "react";
import { ErrorText, Field, buttonClass, secondaryButtonClass } from "@/components/ui";
import { api } from "@/lib/api-client";
import { isEscape } from "@/lib/focus";
import { useAction } from "../../use-action";
import { type Card, type Column, List } from "./list";

type Props = { boardId: string; columns: Column[]; cards: Card[]; canManage: boolean };

export function Lists({ boardId, columns, cards, canManage }: Props) {
  return (
    <div
      role="group"
      aria-label="Lists"
      tabIndex={0}
      // The smallest height keeps a list usable on a phone held sideways: there the page scrolls too.
      // Relative, so that the visually hidden text inside scrolls with it and does not widen the page.
      className="relative flex min-h-64 flex-1 items-start gap-3 overflow-x-auto overscroll-x-contain px-4 pbe-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink sm:px-6"
    >
      {columns.map((column) => (
        <List
          key={column.id}
          column={column}
          cards={cards.filter((card) => card.columnId === column.id)}
        />
      ))}
      <AddList boardId={boardId} count={columns.length} canManage={canManage} />
    </div>
  );
}

type AddListProps = { boardId: string; count: number; canManage: boolean };

function AddList({ boardId, count, canManage }: AddListProps) {
  const { run, pending, error, clearError } = useAction();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const openButton = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  const refused = useRef<HTMLDivElement>(null);

  // The board was closed, or the right to manage it was taken away. The error stays, to say why.
  if (open && !canManage) setOpen(false);

  // The form took the focus with it.
  useEffect(() => {
    if (!canManage && error) refused.current?.focus();
  }, [canManage, error]);

  // A new list pushes the form to the right, maybe off the screen.
  // The braces matter: in new browsers it returns a promise, which an effect must not return.
  useEffect(() => {
    form.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [count, open]);

  useEffect(() => {
    if (open || !refocus.current) return;
    openButton.current?.focus();
    refocus.current = false;
  }, [open]);

  function close() {
    if (pending) return;
    clearError();
    setName("");
    refocus.current = true;
    setOpen(false);
  }

  if (!canManage) {
    return (
      error && (
        <div ref={refused} tabIndex={-1} className="w-[min(18rem,82vw)] shrink-0 rounded-lg">
          <ErrorText>{error}</ErrorText>
        </div>
      )
    );
  }
  if (!open) {
    return (
      <button
        ref={openButton}
        type="button"
        className={`${secondaryButtonClass} min-h-11 shrink-0`}
        onClick={() => {
          clearError();
          setOpen(true);
        }}
      >
        Add a list
      </button>
    );
  }
  return (
    <form
      ref={form}
      aria-label="Add a list"
      method="post"
      className="w-[min(18rem,82vw)] shrink-0 space-y-3 rounded-xl bg-card p-3"
      onKeyDown={(event) => {
        if (isEscape(event)) close();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        void run(async () => {
          await api(`/boards/${boardId}/columns`, { method: "POST", body: { name } });
          // The next name may already be there.
          setName((current) => (current === name ? "" : current));
        }, `List ${name.trim()} added`);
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
      <ErrorText>{error}</ErrorText>
      <div className="flex flex-wrap gap-2">
        <button type="submit" aria-disabled={pending} aria-busy={pending} className={buttonClass}>
          Add list
        </button>
        <button type="button" aria-disabled={pending} className={`${secondaryButtonClass} min-h-11`} onClick={close}>
          Cancel
        </button>
      </div>
    </form>
  );
}
