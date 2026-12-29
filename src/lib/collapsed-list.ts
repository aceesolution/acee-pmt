import { useSyncExternalStore } from "react";

const CHANGED = "collapsed-list-changed";
/**
 * What this tab shows. Storage is only read the first time a list is shown: a list must not collapse
 * under someone who is typing in it, because it was collapsed in another tab.
 */
const shown = new Map<string, boolean>();
const key = (id: string) => `collapsed-list:${id}`;

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED, onChange);
  return () => window.removeEventListener(CHANGED, onChange);
}

function stored(id: string): boolean {
  try {
    return localStorage.getItem(key(id)) !== null;
  } catch {
    return false;
  }
}

function read(id: string): boolean {
  const collapsed = shown.get(id) ?? stored(id);
  shown.set(id, collapsed);
  return collapsed;
}

function write(id: string, collapsed: boolean): void {
  shown.set(id, collapsed);
  try {
    if (collapsed) localStorage.setItem(key(id), "1");
    else localStorage.removeItem(key(id));
  } catch {
    // Storage is blocked or full: the list stays like this until the page is reloaded.
  }
  window.dispatchEvent(new Event(CHANGED));
}

/** Whether this browser shows the list collapsed. The server and the first render show it open. */
export function useCollapsedList(id: string): [boolean, (collapsed: boolean) => void] {
  const collapsed = useSyncExternalStore(subscribe, () => read(id), () => false);
  return [collapsed, (next) => write(id, next)];
}
