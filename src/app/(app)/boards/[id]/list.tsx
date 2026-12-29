"use client";

import { secondaryButtonClass } from "@/components/ui";
import { useCollapsedList } from "@/lib/collapsed-list";

export type Column = { id: string; name: string };
export type Card = { id: string; columnId: string; title: string };

type Props = { column: Column; cards: Card[] };

const iconButton = `${secondaryButtonClass} shrink-0 border-transparent bg-transparent px-2`;

export function List({ column, cards }: Props) {
  const [collapsed, setCollapsed] = useCollapsedList(column.id);
  const headingId = `list-${column.id}`;
  return (
    <section
      aria-labelledby={headingId}
      className={`flex max-h-full shrink-0 flex-col rounded-xl bg-[color-mix(in_oklab,var(--tone)_6%,var(--color-card))] ${collapsed ? "" : "w-[min(18rem,82vw)]"}`}
    >
      <div className={`flex items-start gap-1 p-1.5 ${collapsed ? "[writing-mode:vertical-rl]" : ""}`}>
        <button
          type="button"
          aria-label={`Cards in ${column.name}`}
          aria-expanded={!collapsed}
          className={iconButton}
          onClick={() => setCollapsed(!collapsed)}
        >
          <svg viewBox="0 0 20 20" className={`size-4 ${collapsed ? "-rotate-90" : ""}`} aria-hidden="true">
            <path d="M5 7.5l5 5 5-5" strokeWidth="2" strokeLinecap="round" className="fill-none stroke-current" />
          </svg>
        </button>
        <div className="min-w-0 flex-1 py-1.5">
          <h2 id={headingId} className="text-base/6 font-bold wrap-anywhere">
            {column.name}
          </h2>
        </div>
        <span className="px-1.5 py-1.5 text-sm text-muted tabular-nums">
          {cards.length}
          <span className="sr-only">{cards.length === 1 ? " card" : " cards"}</span>
        </span>
      </div>
      {!collapsed &&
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
