import { useEffect, useState, useSyncExternalStore } from "react";

const PREFIX = "typed:";
const never = () => () => {};

function read(key: string): string | null {
  try {
    return sessionStorage.getItem(PREFIX + key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    sessionStorage.setItem(PREFIX + key, value);
  } catch {
    // Storage is blocked or full: a page load drops what was typed.
  }
}

/** Forgets what `useTyped` keeps under the keys that start with this. It does not change the page. */
export function forgetTyped(start = ""): void {
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith(PREFIX + start)) sessionStorage.removeItem(key);
    }
  } catch {
    // Storage is blocked: nothing was kept.
  }
}

/**
 * State that survives a page load in this tab. Next.js loads a whole new page when a link or a
 * refresh fails, for example while the app restarts. Use another key when the shape of the value
 * changes: a new version of the app reads what the old one kept.
 */
export function useTyped<T>(key: string, initial: T) {
  const [state, setState] = useState(initial);
  // The server, and the first render in the browser, do not know what was kept.
  const inBrowser = useSyncExternalStore(never, () => true, () => false);
  const [restored, setRestored] = useState(false);
  if (inBrowser && !restored) {
    setRestored(true);
    const kept = read(key);
    if (kept !== null) setState(JSON.parse(kept) as T);
  }

  useEffect(() => {
    if (!restored) return;
    write(key, JSON.stringify(state));
    // Closed, or left without a page load: gone, like other state. A page load does not run this.
    return () => forgetTyped(key);
  }, [key, state, restored]);

  return [state, setState] as const;
}
