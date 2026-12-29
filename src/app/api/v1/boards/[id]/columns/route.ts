import { boardIdParams } from "@/server/boards/schemas";
import { createColumnBody } from "@/server/columns/schemas";
import { createColumn } from "@/server/columns/service";
import { handler, json } from "@/server/http/handler";

export const POST = handler({ params: boardIdParams, body: createColumnBody }, async ({ user, params, body }) =>
  json({ column: await createColumn(user, params.id, body) }, 201),
);
