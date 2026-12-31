"use client";

import { createContext, useContext, useEffect, useLayoutEffect, useSyncExternalStore } from "react";
import { setPageUser } from "./api-client";

const PREFIX = "typed:";
/** When someone last logged out: in localStorage for the browser, in sessionStorage as this tab knows it. */
const LOGOUT = "logged-out";
const all = <T,>(state: T) => state;
const Typist = createContext("");
let loggedOut = false;
/** How many parts of this page are for one person. */
let personal = 0;
/** The last logout this page noticed. A later page of this tab can know a newer one, and the Back button brings this one back. */
let noticed: string | undefined;
/** Someone logged out while this page was on its way, so it can show their work. */
let outdated = false;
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
  forgetAfterLogout();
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

/** Not `reload`, which would send a form again if that is how this page was made. */
function loadAgain(): void {
  location.replace(location.pathname + location.search);
}

/**
 * Also loads the page again if it shows the last person's work. A tab hears nothing while it shows
 * another website, or when the browser put it to sleep.
 */
function forgetAfterLogout(): void {
  try {
    const last = localStorage.getItem(LOGOUT) ?? "";
    noticed ??= sessionStorage.getItem(LOGOUT) ?? "";
    if (last === noticed) return;
    noticed = last;
    forget(() => true);
    queueMicrotask(changed); // Not now: this can be called while rendering.
    sessionStorage.setItem(LOGOUT, last); // Fails when the storage is full. Then each load would ask for the next.
    if (personal > 0) loadAgain();
    else outdated = Number(last) > performance.timeOrigin;
  } catch {
    // Storage is blocked: nothing was kept.
  }
}

/** What this tab asks for after a login is up to date, although someone logged out while it showed the login page. */
export function noticeLogin(): void {
  forgetAfterLogout();
  outdated = false;
}

/** When someone last logged out of this browser. */
export function lastLogout(): string {
  try {
    return localStorage.getItem(LOGOUT) ?? "";
  } catch {
    return "";
  }
}

/**
 * The way out when a login has ended. A whole new page, because this one shows someone's work, and
 * without a connection the router would leave it there.
 */
export function leaveForLogin(): void {
  location.replace("/login");
}

/** For every page, also the ones without a login. */
export function ForgetTyped() {
  useEffect(() => {
    forgetAfterLogout();
    // A page that was asleep did not hear the first one.
    const events = ["storage", "pageshow", "visibilitychange"];
    for (const event of events) window.addEventListener(event, forgetAfterLogout);
    return () => events.forEach((event) => window.removeEventListener(event, forgetAfterLogout));
  }, []);
  return null;
}

/** Forgets everything, and keeps nothing more: the page can still be typed in until it is gone. */
export function stopKeepingTyped(): void {
  loggedOut = true;
  forget(() => true);
  changed();
  try {
    noticed = String(Date.now()); // This tab is leaving its page already.
    localStorage.setItem(LOGOUT, noticed);
    sessionStorage.setItem(LOGOUT, noticed);
  } catch {
    // Storage is blocked: nothing was kept.
  }
}

/**
 * Whose page it is, and whose text. In the layout, and again in every page: a login can end without
 * logging out, and a link then gives the next person's page inside the last person's layout.
 */
export function TypedBy({ user, children }: { user: string; children?: React.ReactNode }) {
  const around = useContext(Typist);
  useLayoutEffect(() => {
    if (!around) setPageUser(user);
    else if (around !== user) loadAgain();
    forgetAfterLogout(); // Before it counts as personal: a page that was asked for after the logout is up to date.
    if (outdated) loadAgain();
    outdated = false; // Once is enough, however many of these the page has.
    personal++;
    forget((key) => loggedOut || !key.endsWith(`|${user}`));
    loggedOut = false;
    changed();
    return () => void personal--;
  }, [user, around]);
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

  /** Gives the new state. Also works when the component is gone. Not while rendering: it changes what other components show. */
  function set(update: (state: T) => T) {
    const before = read(key, afterLoad) ?? initial;
    const after = update(before);
    if (after !== before) write(key, after);
    return after;
  }

  return [kept ?? initial, set] as const;
}
