import { DrizzleQueryError } from "drizzle-orm";

const MAX_LOG_TEXT = 300;

/** What is safe to log from a database error: the whole object can carry query values. */
export function errorSummary(err: unknown): { message?: string; code?: string; stack?: string } {
  // Drizzle's own message, and so its stack, lists the query parameters; the driver's error
  // underneath does not. All three come from the same object, so that none can bring them back.
  const source = err instanceof DrizzleQueryError ? err.cause : err;
  const { message, code, stack } = (source ?? {}) as { message?: string; code?: string; stack?: string };
  return { message, code, stack };
}

/** One log line of bounded length: text from a request must not forge lines or fill the log. */
function logText(text: string): string {
  const start = text.slice(0, MAX_LOG_TEXT).replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ");
  return text.length > MAX_LOG_TEXT ? `${start}...` : start;
}

/**
 * A log argument with every error in it, however deeply nested in objects and arrays, replaced by
 * its summary, and all other text by one short line. Anything nested too deeply to check is left out, which also ends cycles.
 */
export function withoutErrorValues(value: unknown, depth = 0): unknown {
  if (value instanceof Error) return errorSummary(value);
  if (typeof value === "string") return logText(value);
  if (typeof value !== "object" || value === null) return value;
  if (depth === 4) return "[not logged]";
  const clean = (item: unknown) => withoutErrorValues(item, depth + 1);
  if (Array.isArray(value)) return value.map(clean);
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, clean(item)]));
}
