import type { KeyboardEvent } from "react";

/** Escape, but not one that only cancels a suggestion while typing. Safari marks that one with 229. */
export const isEscape = (event: KeyboardEvent) =>
  event.key === "Escape" && !event.nativeEvent.isComposing && event.keyCode !== 229;
