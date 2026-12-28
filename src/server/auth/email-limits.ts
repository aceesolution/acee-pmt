import { createHash } from "node:crypto";
import { clientIp, createRateLimiter } from "@/server/http/rate-limit";

const WINDOW_MS = 15 * 60 * 1000;

/**
 * Two counts per email. The low one is for one client address, so that nobody can lock the owner
 * out from elsewhere. The high one is for all addresses together, because an attacker can use many.
 */
const limiters = {
  signIn: {
    address: createRateLimiter({ max: 10, windowMs: WINDOW_MS }),
    overall: createRateLimiter({ max: 50, windowMs: WINDOW_MS }),
  },
  reset: {
    address: createRateLimiter({ max: 3, windowMs: WINDOW_MS }),
    overall: createRateLimiter({ max: 10, windowMs: WINDOW_MS }),
  },
};

export type EmailLimit = keyof typeof limiters;

/** Hashed so that a very long made-up address cannot make the limiter hold much memory. */
function keys(email: string, headers: Headers) {
  const overall = createHash("sha256").update(email.trim().toLowerCase()).digest("base64");
  return { overall, address: `${overall} ${clientIp({ headers })}` };
}

/** Counted up front and taken back on success, so parallel guesses cannot slip past. */
export function checkEmailLimit(kind: EmailLimit, email: string, headers: Headers): void {
  const key = keys(email, headers);
  // This order matters: attempts from a blocked address must not use up the overall count.
  limiters[kind].address.check(key.address);
  limiters[kind].overall.check(key.overall);
}

export function signInSucceeded(email: string, headers: Headers): void {
  const key = keys(email, headers);
  limiters.signIn.address.clear(key.address);
  // Only its own attempt: the guesses from other addresses still count.
  limiters.signIn.overall.undo(key.overall);
}

/** A new password ends the block that guesses at the old one caused. */
export function passwordWasReset(email: string, headers: Headers): void {
  const key = keys(email, headers);
  limiters.signIn.address.clear(key.address);
  limiters.signIn.overall.clear(key.overall);
}

export function resetEmailLimiters(): void {
  for (const { address, overall } of Object.values(limiters)) {
    address.reset();
    overall.reset();
  }
}
