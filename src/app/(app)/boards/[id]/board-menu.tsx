"use client";

import { useEffect, useRef, useState } from "react";
import { ColourPicker } from "@/components/colour-picker";
import { ErrorText, Field, buttonClass, panelClass, secondaryButtonClass } from "@/components/ui";
import { api } from "@/lib/api-client";
import type { BoardBackground } from "@/lib/board-backgrounds";
import { forgetTyped, useTyped } from "@/lib/typed";
import { useAction } from "../../use-action";

type Settings = { name: string; background: BoardBackground };
type Board = Settings & { id: string; closed: boolean; starred: boolean };

/** The star is for everyone. `canManage` adds the settings, or on a closed board only reopening. */
export function BoardMenu({ board, canManage }: { board: Board; canManage: boolean }) {
  const { run, pending, error, clearError } = useAction();
  const kept = `board-settings:${board.id}`;
  /** `from` is the board that the fields were typed over: it can change while the form is open. */
  const [draft, setDraft] = useTyped<(Settings & { from: Settings }) | null>(kept, null);
  /** A form that comes back by itself does not take the focus. */
  const [clicked, setClicked] = useState(false);
  const manageButton = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);

  // Someone else closed the board, or took away the right to manage it.
  if (draft && (board.closed || !canManage)) setDraft(null);
  else if (draft && (draft.from.name !== board.name || draft.from.background !== board.background)) {
    // A field that was not changed here, or was saved after all, follows the board.
    const { name, background } = board;
    setDraft({
      name: [draft.from.name, name].includes(draft.name.trim()) ? name : draft.name,
      background: draft.background === draft.from.background ? background : draft.background,
      from: { name, background },
    });
  }

  // Whatever closed the form or replaced the button, the focus goes to the button that is there now.
  useEffect(() => {
    if (draft || pending || !refocus.current) return;
    manageButton.current?.focus();
    refocus.current = false;
  }, [draft, pending, board.closed]);

  function update(changes: object, success: string) {
    refocus.current = true;
    void run(
      async () => {
        await api(`/boards/${board.id}`, { method: "PATCH", body: changes });
        forgetTyped(kept);
      },
      success,
      () => setDraft(null),
    );
  }

  /** Only what was changed here, so that someone else's change to the other field stays. */
  function draftChanges(): Partial<Settings> {
    if (!draft) return {};
    const name = draft.name.trim();
    return {
      ...(name !== draft.from.name && { name }),
      ...(draft.background !== draft.from.background && { background: draft.background }),
    };
  }

  function dismiss() {
    clearError();
    refocus.current = true;
    setDraft(null);
  }

  function save(event: React.FormEvent) {
    event.preventDefault();
    const changes = draftChanges();
    if (Object.keys(changes).length === 0) return dismiss();
    update(changes, "Board settings saved");
  }

  function toggleStar() {
    refocus.current = false;
    void run(
      () => api(`/boards/${board.id}/star`, { method: board.starred ? "DELETE" : "PUT" }),
      board.starred ? `${board.name} is no longer starred` : `${board.name} starred`,
    );
  }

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
                setClicked(true);
                const { name, background } = board;
                setDraft({ name, background, from: { name, background } });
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
              autoFocus={clicked}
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
                onClick={() => update({ ...draftChanges(), closed: true }, "Board closed")}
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
