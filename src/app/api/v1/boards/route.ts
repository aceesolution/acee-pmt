import { createBoardBody, listBoardsQuery } from "@/server/boards/schemas";
import { createBoard, listBoards } from "@/server/boards/service";
import { handler, json } from "@/server/http/handler";
import { assertCan } from "@/server/permissions/permissions";

export const GET = handler({ query: listBoardsQuery }, async ({ user, query }) => {
  assertCan(user, "boards.view");
  return json({ boards: await listBoards(user, query) });
});

export const POST = handler({ body: createBoardBody }, async ({ user, body }) =>
  json({ board: await createBoard(user, body) }, 201),
);
