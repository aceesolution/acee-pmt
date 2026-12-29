import { cardIdParams, updateCardBody } from "@/server/cards/schemas";
import { getCard, updateCard } from "@/server/cards/service";
import { handler, json } from "@/server/http/handler";
import { assertCan } from "@/server/permissions/permissions";

export const GET = handler({ params: cardIdParams }, async ({ user, params }) => {
  assertCan(user, "boards.view");
  return json({ card: await getCard(params.id) });
});

export const PATCH = handler({ params: cardIdParams, body: updateCardBody }, async ({ user, params, body }) =>
  json({ card: await updateCard(user, params.id, body) }),
);
