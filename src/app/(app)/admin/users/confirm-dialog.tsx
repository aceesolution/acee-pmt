"use client";

import { useId, useLayoutEffect, useRef } from "react";
import { ErrorText, buttonClass, secondaryButtonClass } from "@/components/ui";
import type { Confirmation } from "@/lib/admin-changes";

type Props = {
  confirmation: Confirmation;
  pending: boolean;
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
};

/** A modal question. It is open for as long as it is rendered. */
export function ConfirmDialog({ confirmation, pending, error, onConfirm, onCancel }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();

  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-body`}
      // Escape. Ignored while the change is being sent.
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) onCancel();
      }}
      // A browser may close it all the same on a second Escape.
      onClose={() => {
        if (!ref.current?.open) onCancel();
      }}
      className="m-auto w-[min(100%_-_2rem,28rem)] rounded-2xl border border-line border-bs-4 border-bs-accent bg-card p-5 text-ink shadow-xl shadow-ink/20 backdrop:bg-ink/40"
    >
      <div className="space-y-4">
        <h2 id={`${id}-title`} className="text-lg font-bold wrap-anywhere">
          {confirmation.title}
        </h2>
        <p id={`${id}-body`} className="text-sm">
          {confirmation.body}
        </p>
        <ErrorText>{error}</ErrorText>
        <div className="flex flex-wrap justify-end gap-2">
          {/* First, so that it takes the focus. */}
          <button type="button" disabled={pending} className={`${secondaryButtonClass} min-h-11`} onClick={onCancel}>
            Cancel
          </button>
          <button type="button" aria-disabled={pending} aria-busy={pending} className={buttonClass} onClick={onConfirm}>
            {confirmation.confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
