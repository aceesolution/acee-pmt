"use client";

import { useEffect, useRef } from "react";
import { secondaryButtonClass } from "@/components/ui";
import { useCollapsedList } from "@/lib/collapsed-list";
import { focusIsLost } from "@/lib/focus";
import type { useAction } from "../../use-action";
import { ListSettings } from "./list-settings";

export type Column = { id: string; name: string; isDone: boolean; wipLimit: number | null };
export type Card = { id: string; columnId: string; title: string };

type Props = {
  boardId: string;
  column: Column;
  cards: Card[];
  canManage: boolean;
  settings: ReturnType<typeof useAction>;
  editing: boolean;
  /** A change is being sent, or another list has its settings open and may hold unsaved text. */
  locked: boolean;
  onEdit: (open: boolean) => void;
};

const iconButton = `${secondaryButtonClass} shrink-0 border-transparent bg-transparent px-2`;

export function List({ boardId, column, cards, canManage, settings, editing, locked, onEdit }: Props) {
  const [isCollapsed, setCollapsed] = useCollapsedList(column.id);
  // Collapsing would throw away what was typed in the settings.
  const collapsed = isCollapsed && !editing;
  const collapseButton = useRef<HTMLButtonElement>(null);
  const settingsButton = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  const headingId = `list-${column.id}`;
  const overLimit = column.wipLimit !== null && cards.length > column.wipLimit;

  useEffect(() => {
    if (editing || !refocus.current) return;
    refocus.current = false;
    // Saving takes a moment, and the user may be typing somewhere else by now.
    if (!focusIsLost()) return;
    // The settings button is missing if the list was collapsed in another tab, or the board was closed.
    (settingsButton.current ?? collapseButton.current)?.focus();
  }, [editing]);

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
          aria-disabled={editing}
          onClick={() => {
            if (!editing) setCollapsed(!collapsed);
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
            aria-disabled={locked}
            onClick={() => {
              if (locked) return;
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
            aria-labelledby={headingId}
            // Safari does not let the keyboard reach a scrolling element by itself.
            tabIndex={0}
            className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-y-contain rounded-b-xl px-2 pbe-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink"
          >
            {cards.map((card) => (
              <li key={card.id} className="rounded-lg border border-line bg-card px-3 py-2 text-sm wrap-anywhere">
                {card.title}
              </li>
            ))}
          </ul>
        ))}
    </section>
  );
}
