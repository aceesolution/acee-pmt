import { boardIdParams, columnSchema } from "@/server/boards/schemas";
import { documentRoute } from "@/server/http/openapi";
import { z } from "@/server/http/zod";
import { columnIdParams, createColumnBody, moveColumnBody, updateColumnBody } from "./schemas";

documentRoute({
  method: "post",
  path: "/api/v1/boards/{id}/columns",
  operationId: "createColumn",
  summary: "Add a list at the end of a board (admin, or lead of the team)",
  tag: "Lists",
  params: boardIdParams,
  body: createColumnBody,
  response: { status: 201, description: "Created", schema: z.object({ column: columnSchema }) },
  errors: [401, 403, 404, 409],
});

documentRoute({
  method: "patch",
  path: "/api/v1/columns/{id}",
  operationId: "updateColumn",
  summary: "Rename, limit, archive or restore a list (admin, or lead of the team)",
  tag: "Lists",
  params: columnIdParams,
  body: updateColumnBody,
  response: { status: 200, description: "Updated", schema: z.object({ column: columnSchema }) },
  errors: [401, 403, 404, 409],
});

documentRoute({
  method: "patch",
  path: "/api/v1/columns/{id}/move",
  operationId: "moveColumn",
  summary: "Move a list to another place on its board (admin, or lead of the team)",
  tag: "Lists",
  params: columnIdParams,
  body: moveColumnBody,
  response: { status: 200, description: "Moved", schema: z.object({ column: columnSchema }) },
  errors: [401, 403, 404, 409],
});

documentRoute({
  method: "post",
  path: "/api/v1/columns/{id}/make-done",
  operationId: "makeColumnDone",
  summary: "Make this the board's Done list instead of the current one (admin, or lead of the team)",
  tag: "Lists",
  params: columnIdParams,
  response: { status: 200, description: "Marked", schema: z.object({ column: columnSchema }) },
  errors: [401, 403, 404, 409],
});
