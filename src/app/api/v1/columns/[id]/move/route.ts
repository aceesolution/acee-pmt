import { columnIdParams, moveColumnBody } from "@/server/columns/schemas";
import { moveColumn } from "@/server/columns/service";
import { handler, json } from "@/server/http/handler";

export const PATCH = handler({ params: columnIdParams, body: moveColumnBody }, async ({ user, params, body }) =>
  json({ column: await moveColumn(user, params.id, body.afterColumnId) }),
);
