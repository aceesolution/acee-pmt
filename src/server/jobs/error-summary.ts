import { DrizzleQueryError } from "drizzle-orm";

/** What is safe to log from a database error: the whole object can carry query values. */
export function errorSummary(err: unknown): { message?: string; code?: string } {
  // Drizzle's own message lists the query parameters; the driver's error underneath does not.
  const source = err instanceof DrizzleQueryError ? err.cause : err;
  const { message, code } = (source ?? {}) as { message?: string; code?: string };
  return { message, code };
}
