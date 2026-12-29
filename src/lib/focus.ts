import type { KeyboardEvent } from "react";

/**
 * Whether nothing that is used now has the focus. The browser moves it to the body when the focused
 * element goes away. Safari does not focus a clicked button, but the scrolling group around it.
 */
export const focusIsLost = () => document.activeElement?.matches("body, [role=group]") ?? true;

/** Escape, but not one that only cancels a suggestion while typing. Safari marks that one with 229. */
export const isEscape = (event: KeyboardEvent) =>
  event.key === "Escape" && !event.nativeEvent.isComposing && event.keyCode !== 229;
