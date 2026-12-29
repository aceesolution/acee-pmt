import { createCardBody } from "@/server/cards/schemas";
import { createCard } from "@/server/cards/service";
import { columnIdParams } from "@/server/columns/schemas";
import { handler, json } from "@/server/http/handler";

export const POST = handler({ params: columnIdParams, body: createCardBody }, async ({ user, params, body }) =>
  json({ card: await createCard(user, params.id, body) }, 201),
);
