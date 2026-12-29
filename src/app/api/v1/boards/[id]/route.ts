import { boardIdParams, updateBoardBody } from "@/server/boards/schemas";
import { getBoard, updateBoard } from "@/server/boards/service";
import { handler, json } from "@/server/http/handler";
import { assertCan } from "@/server/permissions/permissions";

export const GET = handler({ params: boardIdParams }, async ({ user, params }) => {
  assertCan(user, "boards.view");
  return json(await getBoard(user, params.id));
});

export const PATCH = handler({ params: boardIdParams, body: updateBoardBody }, async ({ user, params, body }) =>
  json({ board: await updateBoard(user, params.id, body) }),
);
