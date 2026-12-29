import { useSyncExternalStore } from "react";

const CHANGED = "collapsed-list-changed";
const key = (id: string) => `collapsed-list:${id}`;

function subscribe(onChange: () => void) {
  // "storage" is only sent to the other tabs.
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGED, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGED, onChange);
  };
}

function read(id: string): boolean {
  try {
    return localStorage.getItem(key(id)) !== null;
  } catch {
    return false; // Storage is blocked in this browser.
  }
}

function write(id: string, collapsed: boolean): void {
  try {
    if (collapsed) localStorage.setItem(key(id), "1");
    else localStorage.removeItem(key(id));
  } catch {
    return;
  }
  window.dispatchEvent(new Event(CHANGED));
}

/** Whether this browser shows the list collapsed. The server and the first render show it open. */
export function useCollapsedList(id: string): [boolean, (collapsed: boolean) => void] {
  const collapsed = useSyncExternalStore(subscribe, () => read(id), () => false);
  return [collapsed, (next) => write(id, next)];
}
