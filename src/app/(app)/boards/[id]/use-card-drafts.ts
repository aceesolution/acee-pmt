import { useEffect, useState } from "react";
import { actionFailure } from "@/lib/app-errors";
import { useAction } from "../../use-action";
import { changeBoard } from "./change-board";

/** The open form of one list. It keeps its own error, because it also keeps the title that failed. */
export type CardDraft = {
  list: string;
  title: string;
  error: string | null;
  /** The list does not take cards any more. */
  gone: boolean;
};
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

  const [wasPending, setWasPending] = useState(pending);
  if (pending !== wasPending) setWasPending(pending);

  for (const [id, draft] of Object.entries(drafts)) {
    const gone = !(canAdd && columns.some((column) => column.id === id));
    // While it is being sent, it is not known yet what became of it.
    if (gone === draft.gone || (id === sendingTo && !draft.error)) continue;
    // Only a card whose sending ends right now can have failed for this reason; an older error is about
    // something else. Once the list is back, the reason is out of date.
    const error = gone && id === sentTo && (pending || wasPending) ? draft.error : null;
    if (gone && !draft.title.trim() && !error) {
      setDrafts((all) => without(all, id));
      setTimesLost((times) => times + 1);
    } else {
      setDrafts((all) => ({ ...all, [id]: { ...draft, gone, error } }));
    }
  }

  // A link loads a whole new page when the app was just updated, and that would throw away what was typed.
  const typed = Object.values(drafts).some((draft) => draft.title.trim());
  useEffect(() => {
    if (!typed) return;
    const ask = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Runs when the answer was to stay. Next.js still waits for the page to go away then, and shows no
      // change any more. It starts again on the event of a page that comes back.
      setTimeout(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    };
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [typed]);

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
    lost: Object.entries(drafts)
      .filter(([, draft]) => draft.gone)
      .map(([id, draft]) => ({ id, ...draft })),
    /** How often a form without a title went away: it may have taken the focus with it. */
    timesLost,
    pending,
    sendingTo,
    open: ({ id, name }: { id: string; name: string }) =>
      setDrafts((all) => ({ ...all, [id]: { list: name, title: "", error: null, gone: false } })),
    close: (id: string) => setDrafts((all) => without(all, id)),
    setTitle: (id: string, title: string) => update(id, () => ({ title })),
    send,
  };
}
