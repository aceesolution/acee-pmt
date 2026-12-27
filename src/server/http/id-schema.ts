import { z } from "./zod";

/**
 * An id sent by a client: a UUID, returned in lower case. PostgreSQL matches a UUID in either case
 * but JavaScript string comparison does not. Response schemas can keep `z.uuid()`.
 */
export const idSchema = z.uuid().toLowerCase();
