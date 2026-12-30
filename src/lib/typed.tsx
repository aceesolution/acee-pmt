"use client";

import { createContext, useContext, useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";

const PREFIX = "typed:";
const never = () => () => {};
const Typist = createContext("");
let loggedOut = false;

function read(key: string): string | null {
  try {
    return sessionStorage.getItem(PREFIX + key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  if (loggedOut) return;
  try {
    sessionStorage.setItem(PREFIX + key, value);
  } catch {
    // Storage is blocked or full: a page load drops what was typed.
  }
}

function forget(matches: (key: string) => boolean): void {
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith(PREFIX) && matches(key.slice(PREFIX.length))) sessionStorage.removeItem(key);
    }
  } catch {
    // Storage is blocked: nothing was kept.
  }
}

/** Forgets what `useTyped` keeps under the keys that start with this. It does not change the page. */
export const forgetTyped = (start: string) => forget((key) => key.startsWith(start));

/** Forgets everything, and keeps nothing more: the page can still be typed in until it is gone. */
export function stopKeepingTyped(): void {
  loggedOut = true;
  forget(() => true);
}

/** Whose text it is. A login can end without logging out, and the next person can use the same tab. */
export function TypedBy({ user, children }: { user: string; children: React.ReactNode }) {
  useLayoutEffect(() => {
    loggedOut = false;
    forget((key) => !key.endsWith(`|${user}`));
  }, [user]);
  return <Typist value={user}>{children}</Typist>;
}

/**
 * State that survives a page load in this tab. Next.js loads a whole new page when a link or a
 * refresh fails, for example while the app restarts. Use another key when the shape of the value
 * changes: a new version of the app reads what the old one kept. The third value tells whether
 * that has been read.
 */
export function useTyped<T>(name: string, initial: T) {
  const key = `${name}|${useContext(Typist)}`;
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

  return [state, setState, restored] as const;
}
