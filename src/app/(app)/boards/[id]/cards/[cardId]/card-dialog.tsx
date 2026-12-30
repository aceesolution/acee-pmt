"use client";

import { useRouter } from "next/navigation";
import { useId, useLayoutEffect, useRef } from "react";
import { secondaryButtonClass } from "@/components/ui";
import { useAction } from "../../../../use-action";
import { CardDetails } from "./card-details";
import type { CardView } from "./load-card";

/** A card over its board. It opened as a step in the browser's history, so closing it goes back. */
export function CardDialog({ view }: { view: CardView }) {
  const router = useRouter();
  const action = useAction();
  const ref = useRef<HTMLDialogElement>(null);
  const closing = useRef(false);
  const titleId = useId();

  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    closing.current = false;
    return () => {
      // Gone already, with the browser's own Back: a save that ends later must not go back again.
      closing.current = true;
      dialog?.close();
    };
  }, []);

  function close() {
    // Going back twice would leave the board as well.
    if (closing.current) return;
    closing.current = true;
    router.back();
  }

  function closeUnlessSaving() {
    if (!action.pending) close();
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
            {view.card.title}
          </h2>
          <button
            type="button"
            aria-disabled={action.pending}
            className={`${secondaryButtonClass} shrink-0`}
            onClick={closeUnlessSaving}
          >
            Close
          </button>
        </div>
        <CardDetails view={view} action={action} onSaved={close} />
      </div>
    </dialog>
  );
}
