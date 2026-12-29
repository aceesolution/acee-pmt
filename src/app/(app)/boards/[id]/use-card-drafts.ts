import { useState } from "react";
import { actionFailure } from "@/lib/app-errors";
import { useAction } from "../../use-action";
import { changeBoard } from "./change-board";

/** The open form of one list. It keeps its own error, because it also keeps the title that failed. */
export type CardDraft = { list: string; title: string; error: string | null };
type Drafts = Record<string, CardDraft>;

function without(drafts: Drafts, id: string): Drafts {
  const rest = { ...drafts };
  delete rest[id];
  return rest;
}

/**
 * The cards being written, by list. Kept above the lists, because a list can go away while someone
 * types in it. One card is sent at a time.
 */
export function useCardDrafts(boardId: string, columns: { id: string; name: string }[], canAdd: boolean) {
  const { run, pending } = useAction();
  const [drafts, setDrafts] = useState<Drafts>({});
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [timesLost, setTimesLost] = useState(0);
  const sendingTo = pending ? sentTo : null;

  const lost = Object.entries(drafts)
    .map(([id, draft]) => ({ id, ...draft }))
    // While it is being sent, it is not known yet what became of it.
    .filter(({ id, error }) => (error || id !== sendingTo) && !(canAdd && columns.some((column) => column.id === id)));

  const empty = lost.find(({ title, error }) => !title.trim() && !error);
  if (empty) {
    setDrafts(without(drafts, empty.id));
    setTimesLost(timesLost + 1);
  }

  /** Does nothing once the form is closed. */
  function update(id: string, change: (draft: CardDraft) => Partial<CardDraft>) {
    setDrafts((all) => (all[id] ? { ...all, [id]: { ...all[id], ...change(all[id]) } } : all));
  }

  function send({ id, name }: { id: string; name: string }, onAdded: () => void) {
    if (pending) return;
    const { title } = drafts[id];
    setSentTo(id);
    update(id, () => ({ error: null }));
    void run(
      async () => {
        try {
          await changeBoard(boardId, `/columns/${id}/cards`, { method: "POST", body: { title } });
        } catch (err) {
          const failure = actionFailure(err);
          if (failure.kind === "message") update(id, () => ({ error: failure.message }));
          throw err;
        }
        // The next title may already be there.
        update(id, (draft) => (draft.title === title ? { title: "" } : {}));
      },
      `Card ${title.trim()} added to ${name}`,
      onAdded,
    );
  }

  return {
    drafts,
    /** Drafts of lists that no longer take cards. */
    lost,
    /** How often a form without a title went away: it may have taken the focus with it. */
    timesLost,
    pending,
    sendingTo,
    open: ({ id, name }: { id: string; name: string }) =>
      setDrafts((all) => ({ ...all, [id]: { list: name, title: "", error: null } })),
    close: (id: string) => setDrafts((all) => without(all, id)),
    setTitle: (id: string, title: string) => update(id, () => ({ title })),
    send,
  };
}
