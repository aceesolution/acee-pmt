"use client";

import { useParams } from "next/navigation";
import { useOffline } from "next/offline";
import { useState } from "react";
import { ErrorText, buttonClass } from "@/components/ui";
import { ApiClientError, api } from "@/lib/api-client";
import { BoardPopUp } from "../../../cards/[cardId]/card-dialog";

/** Only the pop-up fails, so that the board stays, with what is typed on it. */
export default function CardError({ retry }: { error: unknown; retry: () => void }) {
  const { id } = useParams<{ id: string }>();
  const offline = useOffline();
  const [checking, setChecking] = useState(false);
  const [tries, setTries] = useState(0);

  /** `retry` reads the board again too, and would replace it with an error if that fails. So this tries the board first. */
  async function tryAgain() {
    if (checking) return;
    // The check would fail at once. `retry` waits, and opens the card when the connection is back.
    if (offline) {
      retry();
      return;
    }
    setChecking(true);
    try {
      await api(`/boards/${id}`);
    } catch (err) {
      // Any other answer, like a login that has ended, has a page of its own.
      if (!(err instanceof ApiClientError) || err.code === "INTERNAL") {
        setTries((count) => count + 1);
        setChecking(false);
        return;
      }
    }
    setChecking(false);
    retry();
  }

  return (
    <BoardPopUp title="This card did not open">
      {/* A new one each time, so that a screen reader says it again. */}
      <ErrorText key={tries}>Something went wrong. Try again.</ErrorText>
      <button type="button" aria-disabled={checking} className={buttonClass} onClick={tryAgain}>
        Try again
      </button>
    </BoardPopUp>
  );
}
