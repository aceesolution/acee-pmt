"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useId, useLayoutEffect, useRef } from "react";
import { secondaryButtonClass } from "@/components/ui";
import { useAction } from "../../../../use-action";
import { CardDetails } from "./card-details";
import type { CardView } from "./load-card";

export function CardDialog({ view }: { view: CardView }) {
  const action = useAction();
  return (
    <BoardPopUp title={view.card.title} busy={action.pending}>
      <CardInPopUp view={view} action={action} />
    </BoardPopUp>
  );
}

const ClosePopUp = createContext(() => {});

function CardInPopUp(props: { view: CardView; action: ReturnType<typeof useAction> }) {
  return <CardDetails {...props} onSaved={useContext(ClosePopUp)} />;
}

type PopUpProps = { title: string; busy?: boolean; children: React.ReactNode };

/** Opens over the board. It opened as a step in the browser's history, so closing it goes back. */
export function BoardPopUp({ title, busy = false, children }: PopUpProps) {
  const router = useRouter();
  const ref = useRef<HTMLDialogElement>(null);
  const closing = useRef(false);
  const address = useRef("");
  const titleId = useId();

  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    closing.current = false;
    address.current = location.pathname;
    return () => {
      // Gone already, with the browser's own Back: a save that ends later must not go back again.
      closing.current = true;
      dialog?.close();
    };
  }, []);

  function close() {
    // Going back twice would leave the board as well. After the browser's own Back, the address
    // has changed already, but this stays until the board has loaded.
    if (closing.current || location.pathname !== address.current) return;
    closing.current = true;
    router.back();
  }

  function closeUnlessSaving() {
    if (!busy) close();
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      // Escape. Ignored while a change is being sent, because its error would have no place to show.
      onCancel={(event) => {
        event.preventDefault();
        closeUnlessSaving();
      }}
      // A browser may close it all the same on a second Escape.
      onClose={() => {
        if (!ref.current?.open) close();
      }}
      className="m-auto w-[min(100%_-_2rem,36rem)] overflow-y-auto overscroll-contain rounded-2xl border border-line border-bs-4 border-bs-accent bg-card p-5 text-ink shadow-xl shadow-ink/20 transition-opacity duration-200 backdrop:bg-ink/40 starting:opacity-0"
    >
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <h2 id={titleId} className="min-w-0 text-xl/tight font-bold wrap-anywhere">
            {title}
          </h2>
          <button
            type="button"
            aria-disabled={busy}
            className={`${secondaryButtonClass} shrink-0`}
            onClick={closeUnlessSaving}
          >
            Close
          </button>
        </div>
        <ClosePopUp value={close}>{children}</ClosePopUp>
      </div>
    </dialog>
  );
}
