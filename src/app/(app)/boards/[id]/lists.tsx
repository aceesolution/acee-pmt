"use client";

import { type Ref, useEffect, useRef, useState } from "react";
import { ErrorText, Field, buttonClass, secondaryButtonClass } from "@/components/ui";
import { focusIsLost, isEscape } from "@/lib/focus";
import { useAction } from "../../use-action";
import { changeBoard } from "./change-board";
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

/** Once the lists can be changed again, the reason they could not is out of date. */
function useClearOnReturn(canManage: boolean, clearError: () => void) {
  const [before, setBefore] = useState(canManage);
  if (canManage === before) return;
  setBefore(canManage);
  if (canManage) clearError();
}

type RefusedProps = { ref: Ref<HTMLDivElement>; error: string; onDismiss: () => void };

/** Why a change failed, once the form that sent it is gone. */
function Refused({ ref, error, onDismiss }: RefusedProps) {
  return (
    <div ref={ref} tabIndex={-1} className="w-[min(18rem,82vw)] shrink-0 space-y-2 rounded-lg">
      <ErrorText>{error}</ErrorText>
      <button
        type="button"
        className={secondaryButtonClass}
        onClick={(event) => {
          event.currentTarget.closest<HTMLElement>("[role=group]")?.focus();
          onDismiss();
        }}
      >
        Dismiss
      </button>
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
  useClearOnReturn(canManage, clearError);

  // The form took the focus with it.
  useEffect(() => {
    if (!canManage && error && focusIsLost()) refused.current?.focus();
  }, [canManage, error]);

  // A new list pushes the form to the right, maybe off the screen.
  // The braces matter: in new browsers it returns a promise, which an effect must not return.
  const lastCount = useRef(count);
  useEffect(() => {
    if (count >= lastCount.current) {
      form.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    lastCount.current = count;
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
    return error && <Refused ref={refused} error={error} onDismiss={clearError} />;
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
          await changeBoard(boardId, `/boards/${boardId}/columns`, { method: "POST", body: { name } });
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
