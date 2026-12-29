import { z } from "@/server/http/zod";

/**
 * A one-line display name, or a title: trimmed, 1 to `max` characters, no control characters and at least one
 * letter or number. Each rule aborts, so a form gets one message at a time. Safe to import in the browser.
 */
export function singleLineName(max: number, missing = "Enter a name") {
  return z
    .string({ error: missing })
    .trim()
    .min(1, { error: missing, abort: true })
    .max(max, { error: `Use ${max} characters or fewer`, abort: true })
    // PostgreSQL refuses NUL, which would otherwise surface as a 500. The line and paragraph separators
    // also break a line, and bidi controls can make a name read as a different one.
    .refine((name) => !/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/u.test(name), {
      error: "Remove line breaks, tabs and other control characters",
      abort: true,
    })
    // Half of a cut emoji. PostgreSQL refuses it in JSON, so writing the activity would fail.
    .refine((name) => !/\p{Cs}/u.test(name), { error: "Remove the broken character", abort: true })
    // Not a ban on invisible characters: Nepali text and emoji need zero-width joiners.
    .refine((name) => /[\p{L}\p{N}]/u.test(name), { error: "Include at least one letter or number" });
}
