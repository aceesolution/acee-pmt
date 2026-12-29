/** The browser moves the focus to the body when the focused element goes away. */
export const focusIsLost = () => document.activeElement === null || document.activeElement === document.body;
