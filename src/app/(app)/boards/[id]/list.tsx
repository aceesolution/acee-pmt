"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { secondaryButtonClass } from "@/components/ui";
import { useCollapsedList } from "@/lib/collapsed-list";
import { focusIsLost } from "@/lib/focus";
import type { useAction } from "../../use-action";
import { AddCard } from "./add-card";
import { ListSettings } from "./list-settings";
import type { useCardDrafts } from "./use-card-drafts";

export type Column = { id: string; name: string; isDone: boolean; wipLimit: number | null };
export type Card = { id: string; columnId: string; title: string };

type Props = {
  boardId: string;
  column: Column;
  cards: Card[];
  canManage: boolean;
  /** Missing for someone who may not add cards. */
  adding: ReturnType<typeof useCardDrafts> | null;
  settings: ReturnType<typeof useAction>;
  editing: boolean;
  /** A change is being sent, or another list has its settings open and may hold unsaved text. */
  locked: boolean;
  onEdit: (open: boolean) => void;
};

const iconButton = `${secondaryButtonClass} shrink-0 border-transparent bg-transparent px-2`;

export function List({ boardId, column, cards, canManage, adding, settings, editing, locked, onEdit }: Props) {
  const [collapsed, setCollapsed] = useCollapsedList(column.id);
  const sendingCard = adding?.sendingTo === column.id;
  // Collapsing would throw away what was typed in the settings, or hide why a card is refused.
  const keptOpen = editing || sendingCard;
  const collapseButton = useRef<HTMLButtonElement>(null);
  const settingsButton = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  const cardList = useRef<HTMLUListElement>(null);
  const [timesAdded, setTimesAdded] = useState(0);
  const headingId = `list-${column.id}`;
  const overLimit = column.wipLimit !== null && cards.length > column.wipLimit;

  useEffect(() => {
    if (editing || !refocus.current) return;
    refocus.current = false;
    // Saving takes a moment, and the user may be typing somewhere else by now.
    if (!focusIsLost()) return;
    // The settings button is missing if the board was closed.
    (settingsButton.current ?? collapseButton.current)?.focus();
  }, [editing]);

  // A new card is the last one, maybe below what the list shows.
  useEffect(() => {
    if (timesAdded > 0) cardList.current?.scrollTo({ top: cardList.current.scrollHeight });
  }, [timesAdded]);

  function closeSettings() {
    refocus.current = true;
    onEdit(false);
  }

  return (
    <section
      aria-labelledby={headingId}
      className={`flex max-h-full shrink-0 flex-col rounded-xl bg-[color-mix(in_oklab,var(--tone)_6%,var(--color-card))] ${collapsed ? "" : "w-[min(18rem,82vw)]"}`}
    >
      <div className={`flex items-start gap-1 p-1.5 ${collapsed ? "[writing-mode:vertical-rl]" : ""}`}>
        <button
          ref={collapseButton}
          type="button"
          aria-label={`Cards in ${column.name}`}
          aria-expanded={!collapsed}
          className={iconButton}
          aria-disabled={keptOpen}
          onClick={() => {
            if (!keptOpen) setCollapsed(!collapsed);
          }}
        >
          <svg viewBox="0 0 20 20" className={`size-4 ${collapsed ? "-rotate-90" : ""}`} aria-hidden="true">
            <path d="M5 7.5l5 5 5-5" strokeWidth="2" strokeLinecap="round" className="fill-none stroke-current" />
          </svg>
        </button>
        <div className="min-w-0 flex-1 py-1.5">
          <h2 id={headingId} className="text-base/6 font-bold wrap-anywhere">
            {column.name}
          </h2>
          {column.isDone && <p className="text-xs text-muted">Done list</p>}
          {overLimit && <p className="text-xs font-semibold text-danger">Over the limit of {column.wipLimit}</p>}
        </div>
        <span
          className={`rounded-md px-1.5 py-1.5 text-sm tabular-nums ${overLimit ? "bg-danger-soft font-semibold text-danger" : "text-muted"}`}
        >
          {cards.length}
          {column.wipLimit !== null && ` / ${column.wipLimit}`}
          <span className="sr-only">{cards.length === 1 ? " card" : " cards"}</span>
        </span>
        {canManage && !collapsed && (
          <button
            ref={settingsButton}
            type="button"
            aria-label={`Settings for ${column.name}`}
            aria-expanded={editing}
            className={iconButton}
            aria-disabled={locked || sendingCard}
            onClick={() => {
              if (locked || sendingCard) return;
              if (editing) closeSettings();
              else onEdit(true);
            }}
          >
            <svg viewBox="0 0 20 20" className="size-4 fill-current" aria-hidden="true">
              <circle cx="4" cy="10" r="1.75" />
              <circle cx="10" cy="10" r="1.75" />
              <circle cx="16" cy="10" r="1.75" />
            </svg>
          </button>
        )}
      </div>
      {editing && <ListSettings boardId={boardId} column={column} action={settings} onClose={closeSettings} />}
      {/* On a phone there is no room for the settings and the cards together. */}
      {!collapsed &&
        !editing &&
        (cards.length === 0 ? (
          <p className="px-3 pbe-3 text-sm text-muted">No cards yet.</p>
        ) : (
          <ul
            ref={cardList}
            aria-labelledby={headingId}
            // Safari does not let the keyboard reach a scrolling element by itself.
            tabIndex={0}
            // Shrinks before the card form does.
            className="min-h-0 flex-1 shrink-[99999] space-y-2 overflow-y-auto overscroll-y-contain rounded-b-xl px-2 pbe-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink"
          >
            {cards.map((card) => (
              <li key={card.id}>
                <Link
                  href={`/boards/${boardId}/cards/${card.id}`}
                  // A board can have hundreds of cards.
                  prefetch={false}
                  className="block rounded-lg border border-line bg-card px-3 py-2 text-sm wrap-anywhere hover:border-line-strong focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink active:bg-board"
                >
                  {card.title}
                </Link>
              </li>
            ))}
          </ul>
        ))}
      {adding && !collapsed && !editing && (
        <AddCard column={column} adding={adding} onAdded={() => setTimesAdded((times) => times + 1)} />
      )}
    </section>
  );
}
