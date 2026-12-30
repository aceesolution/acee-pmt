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
/** When someone last logged out: in localStorage for the browser, in sessionStorage as this tab knows it. */
const LOGOUT = "logged-out";
const never = () => () => {};
const all = <T,>(state: T) => state;
const Typist = createContext("");
let loggedOut = false;
/** Tells the other tabs who is logged in now: an id, or "" after logging out. */
let tabs: BroadcastChannel | null = null;
/** Everything as it is now, by key, until a whole new page loads. sessionStorage has what outlives that. */
const memory = new Map<string, unknown>();
/** The state on the page now, by key. */
const live = new Map<string, (update: never) => void>();

function read<T>(key: string): T | undefined {
  forgetAfterLogout();
  if (memory.has(key)) return memory.get(key) as T;
  try {
    const kept = sessionStorage.getItem(PREFIX + key);
    return kept === null ? undefined : (JSON.parse(kept) as T);
  } catch {
    return undefined;
  }
}

function write<T>(key: string, state: T, toKeep: (state: T) => T): void {
  if (loggedOut) return;
  memory.set(key, state);
  try {
    sessionStorage.setItem(PREFIX + key, JSON.stringify(toKeep(state)));
  } catch {
    // Storage is blocked or full: a page load drops what was typed.
  }
}

function forget(matches: (key: string) => boolean): void {
  for (const key of memory.keys()) if (matches(key)) memory.delete(key);
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith(PREFIX) && matches(key.slice(PREFIX.length))) sessionStorage.removeItem(key);
    }
  } catch {
    // Storage is blocked: nothing was kept.
  }
}

/** A tab hears nothing while it shows another website, or when the browser put it to sleep. */
function forgetAfterLogout(): void {
  try {
    const last = localStorage.getItem(LOGOUT) ?? "";
    if (last === (sessionStorage.getItem(LOGOUT) ?? "")) return;
    forget(() => true);
    sessionStorage.setItem(LOGOUT, last);
  } catch {
    // Storage is blocked: nothing was kept.
  }
}

/** For every page, also the ones without a login. */
export function ForgetTyped() {
  useEffect(() => {
    forgetAfterLogout();
    window.addEventListener("storage", forgetAfterLogout);
    return () => window.removeEventListener("storage", forgetAfterLogout);
  }, []);
  return null;
}

function stop(): void {
  loggedOut = true;
  forget(() => true);
}

/** Forgets everything, and keeps nothing more: the page can still be typed in until it is gone. */
export function stopKeepingTyped(): void {
  stop();
  try {
    localStorage.setItem(LOGOUT, String(Date.now()));
  } catch {
    // Storage is blocked: nothing was kept.
  }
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
 * `toKeep` leaves out what a page load ends, like a request; define it outside the component. Use another name when
 * the shape of the value changes: a new version of the app reads what the old one kept.
 */
export function useTyped<T>(name: string, initial: T, toKeep: (state: T) => T = all) {
  const key = `${name}|${useContext(Typist)}`;
  const [state, setState] = useState(initial);
  // The server, and the first render in the browser, do not know what was kept.
  const inBrowser = useSyncExternalStore(never, () => true, () => false);
  const [restored, setRestored] = useState<{ kept: T | undefined } | null>(null);
  if (inBrowser && !restored) {
    const kept = read<T>(key);
    setRestored({ kept });
    if (kept !== undefined) setState(kept);
  }

  /** What this component knows to be kept. */
  const known = useRef<T>(undefined);
  useLayoutEffect(() => {
    if (!restored) return;
    const now = memory.get(key) as T | undefined;
    // An answer can arrive after the render that read it, and before the component is on the page.
    if (now !== undefined && now !== (known.current ?? restored.kept)) {
      known.current = now;
      setState(now);
      return;
    }
    known.current = state;
    write(key, state, toKeep);
  }, [key, state, restored, toKeep]);

  // An answer can arrive when the component is gone. It then counts for what was kept, and for the
  // component that shows it by now.
  const gone = useRef(false);
  useLayoutEffect(() => {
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
    const before = read<T>(key);
    if (before === undefined) return;
    write(key, update instanceof Function ? update(before) : update, toKeep);
  }

  return [state, set] as const;
}
