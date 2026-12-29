import { boardIdParams } from "@/server/boards/schemas";
import { getBoard } from "@/server/boards/service";
import { handler, json } from "@/server/http/handler";
import { assertCan } from "@/server/permissions/permissions";

export const GET = handler({ params: boardIdParams }, async ({ user, params }) => {
  assertCan(user, "boards.view");
  return json(await getBoard(user, params.id));
});
