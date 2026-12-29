"use client";

import { useEffect, useRef, useState } from "react";
import { ErrorText, Field, buttonClass, secondaryButtonClass } from "@/components/ui";
import { focusIsLost, isEscape } from "@/lib/focus";
import { useAction } from "../../use-action";
import { changeBoard } from "./change-board";
import { type Card, type Column, List } from "./list";

type Props = { boardId: string; columns: Column[]; cards: Card[]; canManage: boolean; canAdd: boolean };

export function Lists({ boardId, columns, cards, canManage, canAdd }: Props) {
  const settings = useAction();
  // The list whose settings are open. Kept here with the error, because the list itself can go away.
  const [editing, setEditing] = useState<string | null>(null);
  const [timesLost, setTimesLost] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);

  // Kept here for the same reason: the list that a card was sent to can go away.
  const addCard = useAction();
  const [addedTo, setAddedTo] = useState<string | null>(null);
  const hasForm = addedTo === null || (canAdd && columns.some((column) => column.id === addedTo));
  const notAdded = useLeftOver(hasForm, addCard);

  const editable = canManage && columns.some((column) => column.id === editing);
  const { error, pending } = settings;
  const [wasPending, setWasPending] = useState(pending);
  if (pending !== wasPending) setWasPending(pending);

  // The list was archived, here or by someone else, or this person may not change it any more.
  if (editing !== null && !editable) {
    setEditing(null);
    // Only a change that ends right now can have failed for this reason; an older error is about something else.
    if (!pending && !wasPending) settings.clearError();
    setTimesLost(timesLost + 1);
  }

  useClearOnReturn(canManage, settings.clearError);

  // The settings took the focus with them.
  useEffect(() => {
    if (timesLost > 0 && focusIsLost()) scroller.current?.focus();
  }, [timesLost]);

  return (
    <div
      ref={scroller}
      role="group"
      aria-label="Lists"
      tabIndex={0}
      // The smallest height keeps a list usable on a phone held sideways: there the page scrolls too.
      // Relative, so that the visually hidden text inside scrolls with it and does not widen the page.
      className="relative flex min-h-64 flex-1 items-start gap-3 overflow-x-auto overscroll-x-contain px-4 pbe-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink sm:px-6"
    >
      {editing === null && error && <Refused error={error} onDismiss={settings.clearError} />}
      {notAdded && <Refused error={notAdded} onDismiss={addCard.clearError} />}
      {columns.map((column) => (
        <List
          key={column.id}
          boardId={boardId}
          column={column}
          cards={cards.filter((card) => card.columnId === column.id)}
          canManage={canManage}
          adding={canAdd ? { action: addCard, columnId: addedTo, setColumnId: setAddedTo } : null}
          settings={settings}
          editing={editing === column.id}
          locked={pending || (editing !== null && editing !== column.id)}
          onEdit={(open) => {
            settings.clearError();
            setEditing(open ? column.id : null);
          }}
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

/** The reason that a change failed, once the form that sent it is gone. */
function useLeftOver(hasForm: boolean, { error, pending, clearError }: ReturnType<typeof useAction>) {
  const [before, setBefore] = useState({ hasForm, pending });
  if (hasForm !== before.hasForm || pending !== before.pending) {
    setBefore({ hasForm, pending });
    // The form is back, or it went away later on, for another reason.
    if (hasForm ? !before.hasForm : before.hasForm && !pending && !before.pending) clearError();
  }
  return hasForm ? null : error;
}

type RefusedProps = { error: string; onDismiss: () => void };

/** Why a change failed, once the form that sent it is gone. It can come late, and be off the screen. */
function Refused({ error, onDismiss }: RefusedProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focusIsLost()) ref.current?.focus();
    else ref.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [error]);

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

  // The board was closed, or the right to manage it was taken away. The error stays, to say why.
  if (open && !canManage) setOpen(false);
  useClearOnReturn(canManage, clearError);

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
    return error && <Refused error={error} onDismiss={clearError} />;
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
