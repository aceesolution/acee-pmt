type PgError = { code?: unknown; constraint?: unknown };

/** The pg error itself, or the one Drizzle wraps in `cause`. */
function pgError(err: unknown): PgError | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  const e = err as PgError & { cause?: PgError };
  if (typeof e.code === "string") return e;
  if (typeof e.cause?.code === "string") return e.cause;
  return undefined;
}

/** With `constraint`, true only if that constraint is the one that failed. */
export function isUniqueViolation(err: unknown, constraint?: string): boolean {
  const e = pgError(err);
  return e?.code === "23505" && (constraint === undefined || e.constraint === constraint);
}

export const isForeignKeyViolation = (err: unknown) => pgError(err)?.code === "23503";
