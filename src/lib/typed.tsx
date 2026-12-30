"use client";

import {
  type SetStateAction,
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

const PREFIX = "typed:";
const never = () => () => {};
const all = <T,>(state: T) => state;
const Typist = createContext("");
let loggedOut = false;
/** Tells the other tabs who is logged in now: an id, or "" after logging out. */
let tabs: BroadcastChannel | null = null;
/** The state on the page now, by key. */
const live = new Map<string, (update: never) => void>();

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

function stop(): void {
  loggedOut = true;
  forget(() => true);
}

/** Forgets everything, and keeps nothing more: the page can still be typed in until it is gone. */
export function stopKeepingTyped(): void {
  stop();
  tabs?.postMessage("");
}

/** Whose text it is. A login can end without logging out, and the next person can use the same tab. */
export function TypedBy({ user, children }: { user: string; children: React.ReactNode }) {
  useLayoutEffect(() => {
    loggedOut = false;
    forget((key) => !key.endsWith(`|${user}`));
  }, [user]);

  // A tab does not notice by itself that someone else uses it now.
  useEffect(() => {
    const channel = new BroadcastChannel("logged-in");
    channel.onmessage = ({ data }) => {
      if (data === user) return;
      if (data === "") stop();
      location.reload();
    };
    channel.postMessage(user);
    tabs = channel;
    return () => {
      tabs = null;
      channel.close();
    };
  }, [user]);
  return <Typist value={user}>{children}</Typist>;
}

/**
 * State that stays in this tab until it is set back, even when the component goes away: someone can
 * be sent to the login page, or Next.js can load a whole new page when a link or a refresh fails.
 * `toKeep` leaves out what is only true now; define it outside the component. Use another name when
 * the shape of the value changes: a new version of the app reads what the old one kept. The third
 * value tells whether that has been read.
 */
export function useTyped<T>(name: string, initial: T, toKeep: (state: T) => T = all) {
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
    write(key, JSON.stringify(toKeep(state)));
  }, [key, state, restored, toKeep]);

  // An answer can arrive when the component is gone. It then counts for what was kept, and for the
  // component that shows it by now.
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    live.set(key, setState);
    return () => {
      gone.current = true;
      if (live.get(key) === setState) live.delete(key);
    };
  }, [key]);

  function set(update: SetStateAction<T>) {
    const current = gone.current ? (live.get(key) as typeof setState | undefined) : setState;
    if (current) return current(update);
    const kept = read(key);
    if (kept === null) return;
    const before = JSON.parse(kept) as T;
    write(key, JSON.stringify(toKeep(update instanceof Function ? update(before) : update)));
  }

  return [state, set, restored] as const;
}
