"use client";

import { useEffect, useRef, useState } from "react";
import { ErrorText, Field, buttonClass, secondaryButtonClass } from "@/components/ui";
import { actionFailure } from "@/lib/app-errors";
import { focusIsLost, isEscape } from "@/lib/focus";
import { useTyped } from "@/lib/typed";
import { useAction } from "../../use-action";
import { MAYBE_SAVED, changeBoard, isUnanswered } from "./change-board";
import { type Card, type Column, List } from "./list";
import { useCardDrafts } from "./use-card-drafts";

type Props = { boardId: string; columns: Column[]; cards: Card[]; canManage: boolean; canAdd: boolean };

export function Lists({ boardId, columns, cards, canManage, canAdd }: Props) {
  const settings = useAction();
  // The list whose settings are open. Kept here with the error, because the list itself can go away.
  const [editing, setEditing] = useState<string | null>(null);
  const [timesLost, setTimesLost] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);

  const adding = useCardDrafts(boardId, columns, canAdd);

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

  // The settings, or an empty card form, took the focus with them.
  const formsLost = timesLost + adding.timesLost;
  useEffect(() => {
    if (formsLost > 0 && focusIsLost()) scroller.current?.focus();
  }, [formsLost]);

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
      {adding.lost.map(({ id, list, title, error }) => (
        <Refused
          key={id}
          error={error ?? `You can no longer add cards to ${list}.`}
          typed={title && `Card title: ${title}`}
          onDismiss={() => adding.close(id)}
        />
      ))}
      {columns.map((column) => (
        <List
          key={column.id}
          boardId={boardId}
          column={column}
          cards={cards.filter((card) => card.columnId === column.id)}
          canManage={canManage}
          adding={canAdd ? adding : null}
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

type RefusedProps = { error: string; typed?: string; onDismiss: () => void };

/** Why a change failed, once the form that sent it is gone. It can come late, and be off the screen. */
function Refused({ error, typed, onDismiss }: RefusedProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focusIsLost()) ref.current?.focus();
    else ref.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [error]);

  return (
    <div ref={ref} tabIndex={-1} className="w-[min(18rem,82vw)] shrink-0 space-y-2 rounded-lg">
      <ErrorText>{error}</ErrorText>
      {typed && <p className="rounded-lg bg-card px-3 py-2 text-sm wrap-anywhere">{typed}</p>}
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

// A page load ends a request, and an error is about the page it was shown on.
const noError = () => null;
const notSending = () => false;

type AddListProps = { boardId: string; count: number; canManage: boolean };

function AddList({ boardId, count, canManage }: AddListProps) {
  const action = useAction();
  // Not the ones of `useAction`: the answer can come after a visit to another page.
  const [error, setError] = useTyped<string | null>(`list:${boardId}:error`, null, noError);
  const [sending, setSending] = useTyped(`list:${boardId}:sending`, false, notSending);
  const pending = action.pending || sending;
  const clearError = () => setError(null);
  const [open, setOpen] = useTyped(`list:${boardId}:open`, false);
  const [name, setName] = useTyped(`list:${boardId}:name`, "");
  /** The name that was sent, until the server answers. The page can load again before that. */
  const [sent, setSent] = useTyped<string | null>(`list:${boardId}:sent`, null);
  /** A form that comes back by itself does not take the focus. */
  const [clicked, setClicked] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const openButton = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);

  // The board was closed, or the right to manage it was taken away. What was typed stays, as for a card.
  if (open && !canManage && !name.trim()) setOpen(false);
  if (clicked && !canManage) setClicked(false);
  useClearOnReturn(canManage, clearError);

  // A new list pushes the form to the right, maybe off the screen.
  // The braces matter: in new browsers it returns a promise, which an effect must not return.
  const lastCount = useRef(count);
  useEffect(() => {
    if (count > lastCount.current || (clicked && count === lastCount.current)) {
      form.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    lastCount.current = count;
  }, [count, open, clicked]);

  useEffect(() => {
    if (open || !refocus.current) return;
    openButton.current?.focus();
    refocus.current = false;
  }, [open]);

  function discard() {
    clearError();
    setName("");
    setSent(null);
    setOpen(false);
  }
  function close() {
    if (pending) return;
    refocus.current = true;
    discard();
  }

  const problem = error ?? (sent === name && !sending ? MAYBE_SAVED : null);
  if (!canManage) {
    if (!open || sending) return error && <Refused error={error} onDismiss={clearError} />;
    return (
      <Refused
        error={problem ?? "You can no longer add lists to this board."}
        typed={`List name: ${name}`}
        onDismiss={discard}
      />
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
          setClicked(true);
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
        if (pending) return;
        void action.run(async () => {
          clearError();
          setSent(name);
          setSending(true);
          try {
            await changeBoard(boardId, `/boards/${boardId}/columns`, { method: "POST", body: { name } });
          } catch (err) {
            const failure = actionFailure(err);
            if (failure.kind === "message") setError(failure.message);
            if (!isUnanswered(err)) setSent(null);
            setSending(false);
            throw err;
          }
          setSent(null);
          setSending(false);
          // The next name may already be there.
          setName((current) => (current === name ? "" : current));
        }, `List ${name.trim()} added`);
      }}
    >
      <Field
        label="List name"
        name="name"
        required
        autoFocus={clicked}
        autoComplete="off"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <ErrorText>{problem}</ErrorText>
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
