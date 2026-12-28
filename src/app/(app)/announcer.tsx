"use client";

import { createContext, useContext, useEffect, useState } from "react";

const AnnounceContext = createContext<(message: string) => void>(() => {});

/** Says that an action worked. An empty message clears the last one. */
export const useAnnounce = () => useContext(AnnounceContext);

const SHOWN_MS = 6000;

/** One status region for every page, so a message outlives the row or form that caused it. */
export function Announcer({ children }: { children: React.ReactNode }) {
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(""), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [message]);

  return (
    <AnnounceContext value={setMessage}>
      {children}
      <div role="status" className="pointer-events-none fixed inset-x-4 inset-be-4 z-10 flex justify-center">
        {message && (
          <p className="max-w-md rounded-lg border border-success/30 bg-success-soft px-4 py-2 text-sm font-semibold text-success shadow-lg shadow-ink/10 wrap-anywhere">
            {message}
          </p>
        )}
      </div>
    </AnnounceContext>
  );
}
