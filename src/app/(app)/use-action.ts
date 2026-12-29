"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { type ActionFailure, actionFailure } from "@/lib/app-errors";
import { ApiClientError } from "@/lib/api-client";
import { useAnnounce } from "./announcer";

/**
 * One change sent to the API from a signed-in page. `pending` lasts until the page shows the result,
 * and `run` does nothing until then, so the same thing cannot be sent twice. Mark the button that
 * calls it `aria-disabled` while pending: a `disabled` button would lose the focus.
 */
export function useAction() {
  const router = useRouter();
  const announce = useAnnounce();
  const [sending, setSending] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [error, setError] = useState<Extract<ActionFailure, { kind: "message" }> | null>(null);
  const busy = useRef(false);
  const pending = sending || refreshing;

  /**
   * `onSuccess` is applied together with the refreshed data, so use it to close what shows the old
   * values. Clear a form inside `action` instead, before more can be typed into it.
   */
  async function run(action: () => Promise<unknown>, success: string, onSuccess?: () => void) {
    if (busy.current || pending) return;
    busy.current = true;
    setSending(true);
    setError(null);
    announce("");
    try {
      await action();
    } catch (err) {
      const failure = actionFailure(err);
      if (failure.kind === "signed-out") {
        // Still busy: this page is on its way out.
        router.replace("/login");
        router.refresh();
        return;
      }
      setError(failure);
      // The change did not fit what is there now, or it may have been saved without an answer.
      // Either way this page may be showing old values.
      if (err instanceof ApiClientError && ["CONFLICT", "INTERNAL"].includes(err.code)) startRefresh(() => router.refresh());
      busy.current = false;
      setSending(false);
      return;
    }
    startRefresh(() => {
      router.refresh();
      onSuccess?.();
      announce(success);
    });
    busy.current = false;
    setSending(false);
  }

  return {
    run,
    pending,
    error: error?.message ?? null,
    errorField: error?.field,
    clearError: () => setError(null),
  };
}
