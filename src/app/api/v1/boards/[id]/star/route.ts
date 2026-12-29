import { boardIdParams } from "@/server/boards/schemas";
import { setBoardStar } from "@/server/boards/service";
import { handler, noContent } from "@/server/http/handler";

export const PUT = handler({ params: boardIdParams }, async ({ user, params }) => {
  await setBoardStar(user, params.id, true);
  return noContent();
});

export const DELETE = handler({ params: boardIdParams }, async ({ user, params }) => {
  await setBoardStar(user, params.id, false);
  return noContent();
});
