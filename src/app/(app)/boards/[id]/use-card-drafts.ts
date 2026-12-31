import { useRouter } from "next/navigation";
import { useLayoutEffect, useRef, useState, useTransition } from "react";
import { ApiClientError, GENERIC_ERROR } from "@/lib/api-client";
import { actionFailure } from "@/lib/app-errors";
import { useTyped } from "@/lib/typed";
import { useAction } from "../../use-action";
import { MAYBE_SAVED, changeBoard, isUnanswered } from "./change-board";

/** The open form of one list. It keeps its own error, because it also keeps the title that failed. */
export type CardDraft = {
  list: string;
  title: string;
  error: string | null;
  /** The title on its way. Kept with the draft, because someone can leave the board and come back before the answer. */
  sent: string | null;
  /** Titles sent since the last card was added whose answers got lost: these cards may have been saved. */
  unsure: string[];
  /** The board shown may be older than that. Loading later proves nothing: it can have been read before. */
  stale: boolean;
  /** The list does not take cards any more. */
  gone: boolean;
};
type Drafts = Record<string, CardDraft>;

function without(drafts: Drafts, id: string): Drafts {
  const rest = { ...drafts };
  delete rest[id];
  return rest;
}

const adding = (titles: string[], title: string) => (titles.includes(title) ? titles : [...titles, title]);

/** A page load ends a request, and an error is about the page it was shown on. The new page has read the board again. */
const afterLoad = (drafts: Drafts): Drafts =>
  Object.fromEntries(
    Object.entries(drafts).map(([id, { sent, unsure, ...draft }]) => [
      id,
      { ...draft, error: null, sent: null, stale: sent !== null, unsure: sent === null ? unsure : adding(unsure, sent) },
    ]),
  );

const closedTo = (list: string) => `You can no longer add cards to ${list}.`;

/** Names the cards, because someone can type another title before they look whether one was saved. */
function withWarning(draft: CardDraft): CardDraft {
  // Hidden while the next one is sent, so that it is noticed again if that answer gets lost too.
  if (draft.unsure.length === 0 || draft.sent !== null) return draft;
  // The reason of a refusal says nothing about an earlier try. "Try again" would add the card twice.
  const known = draft.error === GENERIC_ERROR || draft.error === MAYBE_SAVED ? null : draft.error;
  const reason = known ?? (draft.gone ? closedTo(draft.list) : null);
  const warning = `${draft.unsure.map((title) => `“${title}”`).join(", ")} may have been saved${
    draft.stale
      ? ". If you do not see that on the board, wait until you are online and reload the page before you try again."
      : ". Check the board before you try again."
  }`;
  return { ...draft, error: reason ? `${warning} ${reason}` : warning };
}

/**
 * The cards being written, by list. Kept above the lists, because a list can go away while someone
 * types in it. One card is sent at a time.
 */
export function useCardDrafts(boardId: string, columns: { id: string; name: string }[], canAdd: boolean) {
  const router = useRouter();
  const action = useAction();
  const [refreshing, startRefresh] = useTransition();
  const [drafts, setDrafts] = useTyped<Drafts>(`cards:${boardId}`, {}, afterLoad);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [timesLost, setTimesLost] = useState(0);
  const onItsWay = Object.keys(drafts).find((id) => drafts[id].sent !== null);
  if (onItsWay !== undefined && onItsWay !== sentTo) setSentTo(onItsWay);
  const pending = action.pending || refreshing || onItsWay !== undefined;
  const sendingTo = onItsWay ?? (pending ? sentTo : null);

  // Sent before a visit to another page: `action` knows nothing of it, so this board has to be
  // loaded again here. Not when the server cannot be reached, because that would lose the page.
  const sentBefore = useRef<string>(undefined);
  const awaited = action.pending ? undefined : onItsWay;
  const unreachable = drafts[awaited ?? sentTo ?? ""]?.error === GENERIC_ERROR;
  useLayoutEffect(() => {
    const answered = sentBefore.current !== undefined && awaited === undefined;
    sentBefore.current = awaited;
    if (answered && !unreachable) startRefresh(() => router.refresh());
  }, [awaited, unreachable, router]);

  function drop(id: string) {
    setDrafts((all) => without(all, id));
    setTimesLost((times) => times + 1);
  }

  const wasPending = useRef(false);
  useLayoutEffect(() => {
    for (const [id, draft] of Object.entries(drafts)) {
      const gone = !(canAdd && columns.some((column) => column.id === id));
      // While it is being sent, it is not known yet what became of it.
      if (gone === draft.gone || (id === sendingTo && !draft.error)) continue;
      // Only a card whose sending ends right now can have failed for this reason; an older error is
      // about something else. Once the list is back, the reason is out of date.
      const error = gone && id === sentTo && (pending || wasPending.current) ? draft.error : null;
      if (gone && !draft.title.trim() && !error && draft.unsure.length === 0) {
        drop(id);
      } else {
        update(id, () => ({ gone, error }));
      }
    }
    wasPending.current = pending;
  });

  /** Does nothing once the form is closed, and then gives false. */
  function update(id: string, change: (draft: CardDraft) => Partial<CardDraft>) {
    return id in setDrafts((all) => (all[id] ? { ...all, [id]: { ...all[id], ...change(all[id]) } } : all));
  }

  function send({ id, name }: { id: string; name: string }, onAdded: () => void) {
    if (pending) return;
    const title = drafts[id].title.trim(); // As the server saves it.
    // A logout in another tab may be noticed only now. Someone else can be logged in since.
    if (!update(id, () => ({ error: null, sent: title }))) return;
    void action.run(
      async () => {
        try {
          await changeBoard(boardId, `/columns/${id}/cards`, { method: "POST", body: { title } });
        } catch (err) {
          const failure = actionFailure(err);
          const unanswered = isUnanswered(err);
          // The board is loaded again after a conflict.
          const loads = err instanceof ApiClientError && err.code === "CONFLICT";
          update(id, ({ unsure, stale }) => ({
            error: failure.kind === "message" ? failure.message : null,
            sent: null,
            stale: !loads && (stale || unanswered),
            unsure: unanswered ? adding(unsure, title) : unsure,
          }));
          throw err;
        }
        // The next title may already be there.
        update(id, (draft) => ({
          sent: null,
          unsure: [],
          stale: false,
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
        [id]: { list: name, title: "", error: null, sent: null, unsure: [], stale: false, gone: false },
      })),
    close: (id: string) => setDrafts((all) => without(all, id)),
    setTitle: (id: string, title: string) => update(id, () => ({ title })),
    send,
  };
}
