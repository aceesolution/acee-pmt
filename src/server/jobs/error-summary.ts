/** What is safe to log from a database error: the whole object can carry query values. */
export function errorSummary(err: unknown): { message?: string; code?: string } {
  const { message, code } = (err ?? {}) as { message?: string; code?: string };
  return { message, code };
}
