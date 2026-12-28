"use client";

import { useEffect } from "react";
import { authClient } from "@/lib/auth-client";

const MIN_INTERVAL_MS = 5 * 60 * 1000;
let lastRefresh = 0;

/** Calls get-session from the browser, which renews the session and its cookie. */
export function SessionRefresh() {
  useEffect(() => {
    function refresh() {
      if (Date.now() - lastRefresh < MIN_INTERVAL_MS) return;
      lastRefresh = Date.now();
      // A failure is harmless here: the next focus tries again.
      authClient.getSession().catch(() => {});
    }
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);
  return null;
}
