import { type SQL, sql } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";

/**
 * Sorts a name column the way people expect: "apple" before "Banana", "É" beside "E". The Alpine
 * image of PostgreSQL has only byte order in its own locales, so this names a collation of ICU,
 * which every official image has. Names that are equal here need an id after them for a fixed order.
 */
export function byName(column: PgColumn): SQL {
  return sql`lower(${column} collate "und-x-icu")`;
}
