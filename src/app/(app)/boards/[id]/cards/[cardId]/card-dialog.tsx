"use client";

import { useRouter } from "next/navigation";
import { useId, useLayoutEffect, useRef } from "react";
import { OfflineNotice } from "@/components/offline-notice";
import { secondaryButtonClass } from "@/components/ui";
import { CardDetails } from "./card-details";
import type { CardView } from "./load-card";

export function CardDialog({ view }: { view: CardView }) {
  return (
    <BoardPopUp title={view.card.title}>
      <CardDetails view={view} />
    </BoardPopUp>
  );
}

/** Opens over the board. It opened as a step in the browser's history, so closing it goes back. */
export function BoardPopUp({ title, children }: { title: string; children: React.ReactNode }) {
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
    // Forward, before the board has loaded: this is the same pop-up, open again.
    const reopened = () => {
      if (location.pathname === address.current) closing.current = false;
    };
    window.addEventListener("popstate", reopened);
    return () => {
      window.removeEventListener("popstate", reopened);
      // Gone already, with the browser's own Back.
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

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      // A browser may close it itself on a second Escape. Open until the board has loaded, or going
      // forward to the card, or clicking it again, would show nothing.
      onClose={() => {
        if (!ref.current || ref.current.open) return;
        ref.current.showModal();
        close();
      }}
      className="m-auto w-[min(100%_-_2rem,36rem)] overflow-y-auto overscroll-contain rounded-2xl border border-line border-bs-4 border-bs-accent bg-card p-5 text-ink shadow-xl shadow-ink/20 transition-opacity duration-200 backdrop:bg-ink/40 starting:opacity-0"
    >
      {/* The one on the page is out of reach behind this. */}
      <OfflineNotice />
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <h2 id={titleId} className="min-w-0 text-xl/tight font-bold wrap-anywhere">
            {title}
          </h2>
          <button type="button" className={`${secondaryButtonClass} shrink-0`} onClick={close}>
            Close
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
