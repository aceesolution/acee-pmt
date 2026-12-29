"use client";

import { useEffect, useRef, useState } from "react";
import { ColourPicker } from "@/components/colour-picker";
import { ErrorText, Field, buttonClass, panelClass, secondaryButtonClass } from "@/components/ui";
import { api } from "@/lib/api-client";
import type { BoardBackground } from "@/lib/board-backgrounds";
import { useAction } from "../../use-action";

type Board = { id: string; name: string; background: BoardBackground; closed: boolean; starred: boolean };

/** The star is for everyone. `canManage` adds the settings, or on a closed board only reopening. */
export function BoardMenu({ board, canManage }: { board: Board; canManage: boolean }) {
  const { run, pending, error, clearError } = useAction();
  const [draft, setDraft] = useState<{ name: string; background: BoardBackground } | null>(null);
  const manageButton = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);

  // Whatever closed the form or replaced the button, the focus goes to the button that is there now.
  useEffect(() => {
    if (draft || pending || !refocus.current) return;
    manageButton.current?.focus();
    refocus.current = false;
  }, [draft, pending, board.closed]);

  function update(changes: object, success: string) {
    void run(
      () => api(`/boards/${board.id}`, { method: "PATCH", body: changes }),
      success,
      () => {
        refocus.current = true;
        setDraft(null);
      },
    );
  }

  function dismiss() {
    clearError();
    refocus.current = true;
    setDraft(null);
  }

  function save(event: React.FormEvent) {
    event.preventDefault();
    if (!draft) return;
    const name = draft.name.trim();
    // Only what was changed here, so that someone else's change to the other field stays.
    const changes = {
      ...(name !== board.name && { name }),
      ...(draft.background !== board.background && { background: draft.background }),
    };
    if (Object.keys(changes).length === 0) return dismiss();
    update(changes, "Board settings saved");
  }

  const toggleStar = () =>
    run(
      () => api(`/boards/${board.id}/star`, { method: board.starred ? "DELETE" : "PUT" }),
      board.starred ? `${board.name} is no longer starred` : `${board.name} starred`,
    );

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          aria-label="Star this board"
          aria-pressed={board.starred}
          aria-disabled={pending}
          className={`${secondaryButtonClass} min-w-9 px-2 pointer-coarse:min-w-11`}
          onClick={toggleStar}
        >
          <svg viewBox="0 0 20 20" className="size-5" aria-hidden="true">
            <path
              d="M10 2.2l2.4 4.9 5.4.8-3.9 3.8.9 5.4-4.8-2.6-4.8 2.6.9-5.4L2.2 7.9l5.4-.8z"
              strokeWidth="1.5"
              strokeLinejoin="round"
              className={`stroke-ink ${board.starred ? "fill-accent" : "fill-none"}`}
            />
          </svg>
        </button>
        {canManage &&
          (board.closed ? (
            <button
              key="reopen"
              ref={manageButton}
              type="button"
              aria-disabled={pending}
              className={secondaryButtonClass}
              onClick={() => update({ closed: false }, `${board.name} reopened`)}
            >
              Reopen board
            </button>
          ) : (
            <button
              key="settings"
              ref={manageButton}
              type="button"
              aria-expanded={draft !== null}
              aria-disabled={pending}
              className={secondaryButtonClass}
              onClick={() => {
                if (pending) return;
                if (draft) return dismiss();
                clearError();
                setDraft({ name: board.name, background: board.background });
              }}
            >
              Board settings
            </button>
          ))}
      </div>
      {draft ? (
        <div className="basis-full">
          <form
            aria-label="Board settings"
            method="post"
            className={`${panelClass} ms-auto max-w-xl space-y-4 p-4`}
            onSubmit={save}
          >
            <Field
              label="Board name"
              name="name"
              required
              autoFocus
              autoComplete="off"
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
            <ColourPicker value={draft.background} onChange={(background) => setDraft({ ...draft, background })} />
            <ErrorText>{error}</ErrorText>
            <div className="flex flex-wrap gap-2">
              <button type="submit" aria-disabled={pending} aria-busy={pending} className={buttonClass}>
                Save
              </button>
              <button
                type="button"
                disabled={pending}
                className={`${secondaryButtonClass} min-h-11`}
                onClick={dismiss}
              >
                Cancel
              </button>
              <button
                type="button"
                aria-disabled={pending}
                aria-describedby="close-board-hint"
                className={`${secondaryButtonClass} ms-auto min-h-11`}
                onClick={() => update({ closed: true }, `${board.name} closed`)}
              >
                Close board
              </button>
            </div>
            <p id="close-board-hint" className="text-sm text-muted">
              Closing deletes nothing. The board can be read, but not changed, until it is reopened.
            </p>
          </form>
        </div>
      ) : (
        error && (
          <div className="basis-full">
            <ErrorText>{error}</ErrorText>
          </div>
        )
      )}
    </>
  );
}
