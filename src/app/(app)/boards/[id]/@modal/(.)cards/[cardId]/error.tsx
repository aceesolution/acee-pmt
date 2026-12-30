"use client";

import { ErrorText, buttonClass } from "@/components/ui";
import { BoardPopUp } from "../../../cards/[cardId]/card-dialog";

/** Only the pop-up fails, so that the board stays, with what is typed on it. */
export default function CardError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <BoardPopUp title="This card did not open">
      <ErrorText>Something went wrong. Try again.</ErrorText>
      <button type="button" className={buttonClass} onClick={() => retry()}>
        Try again
      </button>
    </BoardPopUp>
  );
}
