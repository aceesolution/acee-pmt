import { useRouter } from "next/navigation";
import { useLayoutEffect, useRef, useState, useTransition } from "react";
import { GENERIC_ERROR } from "@/lib/api-client";
import { actionFailure } from "@/lib/app-errors";
import { useTyped } from "@/lib/typed";
import { useAction } from "../../use-action";
import { MAYBE_SAVED, changeBoard, isUnanswered } from "./change-board";

/** The open form of one list. It keeps its own error, because it also keeps the title that failed. */
export type CardDraft = {
  list: string;
  title: string;
  error: string | null;
  /** The title that was sent, until the server answers. The page can load again before that. */
  sent: string | null;
  /** It is on its way. Kept with the draft, because someone can leave the board and come back before the answer. */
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

/** A page load ends a request, and an error is about the page it was shown on. `sent` says what matters then. */
const afterLoad = (drafts: Drafts): Drafts =>
  Object.fromEntries(Object.entries(drafts).map(([id, draft]) => [id, { ...draft, error: null, sending: false }]));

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
  const onItsWay = Object.keys(drafts).find((id) => drafts[id].sending);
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
      if (gone && !draft.title.trim() && !error) {
        drop(id);
      } else {
        update(id, () => ({ gone, error }));
      }
    }
    wasPending.current = pending;
  });

  /** Does nothing once the form is closed. */
  function update(id: string, change: (draft: CardDraft) => Partial<CardDraft>) {
    setDrafts((all) => (all[id] ? { ...all, [id]: { ...all[id], ...change(all[id]) } } : all));
  }

  function send({ id, name }: { id: string; name: string }, onAdded: () => void) {
    if (pending) return;
    const title = drafts[id].title.trim(); // As the server saves it.
    // An earlier try may have saved it, whatever becomes of this one.
    const unsure = drafts[id].sent === title;
    update(id, () => ({ error: null, sent: title, sending: true }));
    void action.run(
      async () => {
        try {
          await changeBoard(boardId, `/columns/${id}/cards`, { method: "POST", body: { title } });
        } catch (err) {
          const failure = actionFailure(err);
          update(id, () => ({
            error: failure.kind === "message" ? failure.message : null,
            sent: unsure || isUnanswered(err) ? title : null,
            sending: false,
          }));
          throw err;
        }
        // The next title may already be there.
        update(id, (draft) => ({ sent: null, sending: false, title: draft.title.trim() === title ? "" : draft.title }));
      },
      `Card ${title} added to ${name}`,
      onAdded,
    );
  }

  const shown = Object.fromEntries(
    Object.entries(drafts).map(([id, draft]) => {
      if (draft.sending || draft.sent !== draft.title.trim()) return [id, draft];
      // The reason of a refusal says nothing about an earlier try. "Try again" would add the card twice.
      const reason = draft.error === GENERIC_ERROR || draft.error === MAYBE_SAVED ? null : draft.error;
      return [id, { ...draft, error: reason ? `${MAYBE_SAVED} ${reason}` : MAYBE_SAVED }];
    }),
  );

  return {
    drafts: shown,
    /** Drafts of lists that no longer take cards. */
    lost: Object.entries(shown)
      .filter(([, draft]) => draft.gone)
      .map(([id, draft]) => ({ id, ...draft })),
    /** How often a form without a title went away: it may have taken the focus with it. */
    timesLost,
    pending,
    sendingTo,
    open: ({ id, name }: { id: string; name: string }) =>
      setDrafts((all) => ({ ...all, [id]: { list: name, title: "", error: null, sent: null, sending: false, gone: false } })),
    close: (id: string) => setDrafts((all) => without(all, id)),
    setTitle: (id: string, title: string) => update(id, () => ({ title })),
    send,
  };
}
