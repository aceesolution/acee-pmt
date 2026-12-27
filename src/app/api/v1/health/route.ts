import { pool } from "@/db/client";
import { handler, json } from "@/server/http/handler";

// No session lookup: it queries the database, so a failure there would turn the 503 into a 500.
export const GET = handler({ auth: false, session: false }, async () => {
  try {
    await pool.query("select 1");
    return health("ok", 200);
  } catch {
    return health("unavailable", 503);
  }
});

function health(status: "ok" | "unavailable", code: number): Response {
  const res = json({ status }, code);
  res.headers.set("cache-control", "no-store");
  return res;
}
