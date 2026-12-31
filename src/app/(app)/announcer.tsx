"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { secondaryButtonClass } from "@/components/ui";
import { lastLogout } from "@/lib/typed";

const AnnounceContext = createContext<(message: string, failed?: boolean, keep?: boolean) => void>(() => {});

const KEPT = "failure";
/** For a whole new page of this tab, until it is dismissed or someone logs out. Without storage it is only on this page. */
function keepFailure(message: string) {
  try {
    if (message) sessionStorage.setItem(KEPT, `${lastLogout()}|${message}`);
    else sessionStorage.removeItem(KEPT);
  } catch {}
}
function keptFailure() {
  try {
    const [logout, message] = sessionStorage.getItem(KEPT)?.split("|") ?? [];
    return logout === lastLogout() ? message : null;
  } catch {
    return null;
  }
}

/**
 * Says that an action worked, or that it `failed` after its form had gone. An empty message clears the last
 * success. A failure stays until it is dismissed, with `keep` also when a whole new page loads.
 */
export const useAnnounce = () => useContext(AnnounceContext);

const SHOWN_MS = 6000;

/** One status region for every page, so a message outlives the row or form that caused it. */
export function Announcer({ children }: { children: React.ReactNode }) {
  const [message, setMessage] = useState("");
  const [failures, setFailures] = useState<string[]>([]);
  const announce = useCallback((message: string, failed = false, keep = false) => {
    if (keep) keepFailure(message);
    if (failed) setFailures((all) => [...all.filter((one) => one !== message), message]);
    else setMessage(message);
  }, []);

  useEffect(() => {
    const kept = keptFailure();
    if (!kept) return;
    const timer = setTimeout(() => announce(kept, true));
    return () => clearTimeout(timer);
  }, [announce]);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => announce(""), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [message, announce]);

  function dismiss(failure: string) {
    if (keptFailure() === failure) keepFailure("");
    setFailures((all) => all.filter((one) => one !== failure));
  }

  return (
    <AnnounceContext value={announce}>
      {children}
      <div className="pointer-events-none fixed inset-x-4 inset-be-4 z-10 flex flex-col items-center gap-2">
        {failures.map((failure) => (
          <Failure key={failure} onDismiss={() => dismiss(failure)}>
            {failure}
          </Failure>
        ))}
        <div role="status">{message && <Message>{message}</Message>}</div>
      </div>
    </AnnounceContext>
  );
}

/**
 * Added a moment after the update that asked for it. A dialog that closes in that update hides the
 * status region from screen readers until then, and what is added to a hidden region is not read out.
 */
function Message({ children }: { children: string }) {
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setShown(true));
    return () => clearTimeout(timer);
  }, []);

  if (!shown) return null;
  return (
    <p className="max-w-md rounded-lg border border-success/30 bg-success-soft px-4 py-2 text-sm font-semibold text-success shadow-lg shadow-ink/10 wrap-anywhere">
      {children}
    </p>
  );
}

/** Added once no dialog is open, for the same reason: one may be open long after the update. */
function Failure({ children, onDismiss }: { children: string; onDismiss: () => void }) {
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (shown) return;
    // A dialog that is removed from the page sends no event that could be waited for.
    const timer = setInterval(() => {
      if (!document.querySelector("dialog:modal")) setShown(true);
    }, 200);
    return () => clearInterval(timer);
  }, [shown]);

  if (!shown) return null;
  return (
    <div
      role="alert"
      className="pointer-events-auto flex max-w-md items-center gap-3 rounded-lg border border-danger/30 bg-danger-soft px-4 py-2 text-sm font-semibold text-danger shadow-lg shadow-ink/10"
    >
      <p className="min-w-0 wrap-anywhere">{children}</p>
      <button type="button" className={`${secondaryButtonClass} shrink-0`} onClick={onDismiss}>
        Dismiss
      </button>
    </div>
  );
}
