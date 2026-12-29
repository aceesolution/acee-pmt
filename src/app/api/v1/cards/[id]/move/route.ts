import { cardIdParams, moveCardBody } from "@/server/cards/schemas";
import { moveCard } from "@/server/cards/service";
import { handler, json } from "@/server/http/handler";

export const PATCH = handler({ params: cardIdParams, body: moveCardBody }, async ({ user, params, body }) =>
  json({ card: await moveCard(user, params.id, body) }),
);
