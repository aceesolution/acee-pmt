import { columnIdParams, updateColumnBody } from "@/server/columns/schemas";
import { updateColumn } from "@/server/columns/service";
import { handler, json } from "@/server/http/handler";

export const PATCH = handler({ params: columnIdParams, body: updateColumnBody }, async ({ user, params, body }) =>
  json({ column: await updateColumn(user, params.id, body) }),
);
