"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";

const AnnounceContext = createContext<(message: string, failed?: boolean) => void>(() => {});

/** Says that an action worked, or that it `failed` after its form had gone. An empty message clears the last one. */
export const useAnnounce = () => useContext(AnnounceContext);

const SHOWN_MS = 6000;
const FAILED_SHOWN_MS = 15_000;

/** One status region for every page, so a message outlives the row or form that caused it. */
export function Announcer({ children }: { children: React.ReactNode }) {
  const [{ message, failed }, setShown] = useState({ message: "", failed: false });
  const announce = useCallback((message: string, failed = false) => setShown({ message, failed }), []);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => announce(""), failed ? FAILED_SHOWN_MS : SHOWN_MS);
    return () => clearTimeout(timer);
  }, [message, failed, announce]);

  return (
    <AnnounceContext value={announce}>
      {children}
      <div role="status" className="pointer-events-none fixed inset-x-4 inset-be-4 z-10 flex justify-center">
        {message && <Message failed={failed}>{message}</Message>}
      </div>
    </AnnounceContext>
  );
}

/**
 * Added a moment after the update that asked for it. A dialog that closes in that update hides the
 * status region from screen readers until then, and what is added to a hidden region is not read out.
 */
function Message({ children, failed }: { children: string; failed: boolean }) {
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setShown(true));
    return () => clearTimeout(timer);
  }, []);

  if (!shown) return null;
  return (
    <p
      className={`max-w-md rounded-lg border px-4 py-2 text-sm font-semibold shadow-lg shadow-ink/10 wrap-anywhere ${failed ? "border-danger/30 bg-danger-soft text-danger" : "border-success/30 bg-success-soft text-success"}`}
    >
      {children}
    </p>
  );
}
