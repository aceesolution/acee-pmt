import { cardSchema } from "@/server/boards/schemas";
import { columnIdParams } from "@/server/columns/schemas";
import { documentRoute } from "@/server/http/openapi";
import { z } from "@/server/http/zod";
import { cardIdParams, createCardBody, moveCardBody, updateCardBody } from "./schemas";

documentRoute({
  method: "post",
  path: "/api/v1/columns/{id}/cards",
  operationId: "createCard",
  summary: "Add a card at the bottom of a list (admin, front desk, or lead or member of the team)",
  tag: "Cards",
  params: columnIdParams,
  body: createCardBody,
  response: { status: 201, description: "Created", schema: z.object({ card: cardSchema }) },
  errors: [401, 403, 404, 409],
});

documentRoute({
  method: "get",
  path: "/api/v1/cards/{id}",
  operationId: "getCard",
  summary: "Get a card, also when it is archived",
  tag: "Cards",
  params: cardIdParams,
  response: { status: 200, description: "The card", schema: z.object({ card: cardSchema }) },
  errors: [401, 404],
});

documentRoute({
  method: "patch",
  path: "/api/v1/cards/{id}",
  operationId: "updateCard",
  summary: "Change a card's title or project (admin, or lead or member of the team), archive or restore it (admin or lead)",
  tag: "Cards",
  params: cardIdParams,
  body: updateCardBody,
  response: { status: 200, description: "Updated", schema: z.object({ card: cardSchema }) },
  errors: [401, 403, 404, 409],
});

documentRoute({
  method: "patch",
  path: "/api/v1/cards/{id}/move",
  operationId: "moveCard",
  summary: "Move a card within its list or to another list of the board (admin, or lead or member of the team)",
  tag: "Cards",
  params: cardIdParams,
  body: moveCardBody,
  response: { status: 200, description: "Moved", schema: z.object({ card: cardSchema }) },
  errors: [401, 403, 404, 409],
});
