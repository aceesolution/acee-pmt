import { useEffect } from "react";

/**
 * Lets the browser ask before the page goes away with something typed in it. That is not only for a
 * reload: a link loads a whole new page too when the app was just updated.
 */
export function useUnsaved(typed: boolean) {
  useEffect(() => {
    if (!typed) return;
    const ask = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Runs when the answer was to stay. Next.js still waits for the page to go away then, and shows no
      // change any more. It starts again on the event of a page that comes back.
      setTimeout(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    };
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [typed]);
}
