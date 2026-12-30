import { useState } from "react";
import { GENERIC_ERROR } from "@/lib/api-client";
import { actionFailure } from "@/lib/app-errors";
import { useAction } from "../../use-action";
import { MAYBE_SAVED, changeBoard, isUnanswered } from "./change-board";

/** The open form of one list. It keeps its own error, because it also keeps the title that failed. */
export type CardDraft = {
  list: string;
  title: string;
  error: string | null;
  /** Titles sent since the last card was added whose answers got lost: these cards may have been saved. */
  unsure: string[];
  /** The board did not load again after that, so these cards may be missing from it. */
  stale: boolean;
  sending: boolean;
  /** The list does not take cards any more. */
  gone: boolean;
};
type Drafts = Record<string, CardDraft>;

function without(drafts: Drafts, id: string): Drafts {
  const rest = { ...drafts };
  delete rest[id];
  return rest;
}

const closedTo = (list: string) => `You can no longer add cards to ${list}.`;

/** Names the cards, because someone can type another title before they look whether one was saved. */
function withWarning(draft: CardDraft): CardDraft {
  // Hidden while the next one is sent, so that it is noticed again if that answer gets lost too.
  if (draft.unsure.length === 0 || draft.sending) return draft;
  // The reason of a refusal says nothing about an earlier try. "Try again" would add the card twice.
  const known = draft.error === GENERIC_ERROR || draft.error === MAYBE_SAVED ? null : draft.error;
  const reason = known ?? (draft.gone ? closedTo(draft.list) : null);
  const warning = `${draft.unsure.map((title) => `“${title}”`).join(", ")} may have been saved${
    draft.stale
      ? ", but the board did not load again. Reload the page and check before you try again."
      : ". Check the board before you try again."
  }`;
  return { ...draft, error: reason ? `${warning} ${reason}` : warning };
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
    if (gone && !draft.title.trim() && !error && draft.unsure.length === 0) {
      setDrafts((all) => without(all, id));
      setTimesLost((times) => times + 1);
    } else {
      setDrafts((all) => ({ ...all, [id]: { ...draft, gone, error } }));
    }
  }

  // New lists mean that the board was loaded again, whatever the reason. After the loop, which writes whole drafts.
  const [loaded, setLoaded] = useState(columns);
  if (columns !== loaded) {
    setLoaded(columns);
    setDrafts((all) =>
      Object.fromEntries(Object.entries(all).map(([id, draft]) => [id, { ...draft, stale: false }])),
    );
  }

  /** Does nothing once the form is closed. */
  function update(id: string, change: (draft: CardDraft) => Partial<CardDraft>) {
    setDrafts((all) => (all[id] ? { ...all, [id]: { ...all[id], ...change(all[id]) } } : all));
  }

  function send({ id, name }: { id: string; name: string }, onAdded: () => void) {
    if (pending) return;
    const title = drafts[id].title.trim(); // As the server saves it.
    setSentTo(id);
    update(id, () => ({ error: null, sending: true }));
    void run(
      async () => {
        try {
          await changeBoard(boardId, `/columns/${id}/cards`, { method: "POST", body: { title } });
        } catch (err) {
          const failure = actionFailure(err);
          const message = failure.kind === "message" ? failure.message : null;
          const unanswered = isUnanswered(err);
          update(id, ({ unsure, stale }) => ({
            error: message,
            sending: false,
            // With any other message, `run` loads the board again.
            stale: stale || (unanswered && message === GENERIC_ERROR),
            unsure: unanswered && !unsure.includes(title) ? [...unsure, title] : unsure,
          }));
          throw err;
        }
        // The next title may already be there.
        update(id, (draft) => ({
          unsure: [],
          sending: false,
          title: draft.title.trim() === title ? "" : draft.title,
        }));
      },
      `Card ${title} added to ${name}`,
      onAdded,
    );
  }

  const shown = Object.fromEntries(Object.entries(drafts).map(([id, draft]) => [id, withWarning(draft)]));

  return {
    drafts: shown,
    /** Drafts of lists that no longer take cards. */
    lost: Object.entries(shown)
      .filter(([, draft]) => draft.gone)
      .map(([id, draft]) => ({ id, ...draft, error: draft.error ?? closedTo(draft.list) })),
    /** How often a form without a title went away: it may have taken the focus with it. */
    timesLost,
    pending,
    sendingTo,
    open: ({ id, name }: { id: string; name: string }) =>
      setDrafts((all) => ({
        ...all,
        [id]: { list: name, title: "", error: null, unsure: [], stale: false, sending: false, gone: false },
      })),
    close: (id: string) => setDrafts((all) => without(all, id)),
    setTitle: (id: string, title: string) => update(id, () => ({ title })),
    send,
  };
}
