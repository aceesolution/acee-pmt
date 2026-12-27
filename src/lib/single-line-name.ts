import { z } from "@/server/http/zod";

/**
 * A one-line display name: trimmed, 1 to `max` characters, no control characters and at least one
 * letter or number. Each rule aborts, so a form gets one message at a time. Safe to import in the browser.
 */
export function singleLineName(max: number) {
  return z
    .string({ error: "Enter a name" })
    .trim()
    .min(1, { error: "Enter a name", abort: true })
    .max(max, { error: `Use ${max} characters or fewer`, abort: true })
    // PostgreSQL refuses NUL, which would otherwise surface as a 500.
    .refine((name) => !/\p{Cc}/u.test(name), {
      error: "Remove line breaks, tabs and other control characters",
      abort: true,
    })
    // Not a ban on invisible characters: Nepali text and emoji need zero-width joiners.
    .refine((name) => /[\p{L}\p{N}]/u.test(name), { error: "Include at least one letter or number" });
}
