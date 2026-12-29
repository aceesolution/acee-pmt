"use client";

import { useEffect } from "react";
import { authClient } from "@/lib/auth-client";
import { createSessionRenewal } from "@/lib/session-renewal";

// Signs that someone is using the page. Not a timer: that would keep an unattended computer signed in for ever.
const ACTIVITY = ["focus", "pointerdown", "keydown"] as const;

const renew = createSessionRenewal(() => authClient.getSession());

/** Calls get-session from the browser while the page is used, which renews the session and its cookie. */
export function SessionRefresh() {
  useEffect(() => {
    void renew();
    for (const type of ACTIVITY) window.addEventListener(type, renew);
    return () => {
      for (const type of ACTIVITY) window.removeEventListener(type, renew);
    };
  }, []);
  return null;
}
