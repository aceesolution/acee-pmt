import { createHash } from "node:crypto";
import { createRateLimiter } from "@/server/http/rate-limit";

const WINDOW_MS = 15 * 60 * 1000;

/** Per account, whatever the address: staff share one office IP, and an attacker can use many. */
export const emailLimiters = {
  /** Attempts are counted up front and cleared on success, so parallel guesses cannot slip past. */
  signIn: createRateLimiter({ max: 10, windowMs: WINDOW_MS }),
  reset: createRateLimiter({ max: 3, windowMs: WINDOW_MS }),
};

/** Hashed so that a very long made-up address cannot make the limiter hold much memory. */
export function emailKey(email: string): string {
  return createHash("sha256").update(email.trim().toLowerCase()).digest("base64");
}

export function resetEmailLimiters(): void {
  emailLimiters.signIn.reset();
  emailLimiters.reset.reset();
}
