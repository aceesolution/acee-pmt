"use client";

import { createContext, useContext, useLayoutEffect, useSyncExternalStore } from "react";

const PREFIX = "typed:";
const all = <T,>(state: T) => state;
const Typist = createContext("");
let loggedOut = false;
/**
 * Everything as it is now, by key, until a whole new page loads. sessionStorage has what outlives
 * that. It is not the state of a component, because an answer can arrive while no page shows it.
 */
const memory = new Map<string, unknown>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function changed(): void {
  for (const listener of listeners) listener();
}

/** Gives the same object until it changes, as React asks of a store. */
function read<T>(key: string, afterLoad: (state: T) => T): T | undefined {
  if (!memory.has(key)) {
    try {
      const stored = sessionStorage.getItem(PREFIX + key);
      if (stored !== null) {
        memory.set(key, afterLoad(JSON.parse(stored)));
        sessionStorage.setItem(PREFIX + key, JSON.stringify(memory.get(key))); // For the next load.
      }
    } catch {
      // Storage is blocked or full.
    }
    if (!memory.has(key)) memory.set(key, undefined);
  }
  return memory.get(key) as T | undefined;
}

function write(key: string, state: unknown): void {
  memory.set(key, state);
  try {
    if (!loggedOut) sessionStorage.setItem(PREFIX + key, JSON.stringify(state));
  } catch {
    // Storage is blocked or full: a page load drops what was typed.
  }
  changed();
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

/** Forgets everything, and keeps nothing more: the page can still be typed in until it is gone. */
export function stopKeepingTyped(): void {
  loggedOut = true;
  forget(() => true);
  changed();
}

/** Whose text it is. A login can end without logging out, and the next person can use the same tab. */
export function TypedBy({ user, children }: { user: string; children: React.ReactNode }) {
  useLayoutEffect(() => {
    forget((key) => loggedOut || !key.endsWith(`|${user}`));
    loggedOut = false;
    changed();
  }, [user]);
  return <Typist value={user}>{children}</Typist>;
}

/**
 * State that stays in this tab until it is set back, even when the component goes away: someone can
 * be sent to the login page, or Next.js can load a whole new page when a link or a refresh fails.
 * `afterLoad` leaves out what a page load ends, like a request. Use another name when the shape of the
 * value changes: a new version of the app reads what the old one kept.
 */
export function useTyped<T>(name: string, initial: T, afterLoad: (state: T) => T = all) {
  const key = `${name}|${useContext(Typist)}`;
  // The server, and the first render in the browser, do not know what was kept.
  const kept = useSyncExternalStore(subscribe, () => read(key, afterLoad), () => undefined);

  /** Also works when the component is gone. Not while rendering: it changes what other components show. */
  function set(update: (state: T) => T) {
    const before = read(key, afterLoad) ?? initial;
    const after = update(before);
    if (after !== before) write(key, after);
  }

  return [kept ?? initial, set] as const;
}
