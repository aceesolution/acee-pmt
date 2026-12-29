import { documentRoute } from "@/server/http/openapi";
import { z } from "@/server/http/zod";
import { boardIdParams, boardSchema, cardSchema, columnSchema, createBoardBody, listBoardsQuery } from "./schemas";

documentRoute({
  method: "get",
  path: "/api/v1/boards",
  operationId: "listBoards",
  summary: "List the boards of every team, by name",
  tag: "Boards",
  query: listBoardsQuery,
  response: { status: 200, description: "Boards", schema: z.object({ boards: z.array(boardSchema) }) },
  errors: [401],
});

documentRoute({
  method: "post",
  path: "/api/v1/boards",
  operationId: "createBoard",
  summary: "Create a board with the lists To Do, In Progress, Review and Done (admin, or lead of the team)",
  tag: "Boards",
  body: createBoardBody,
  response: { status: 201, description: "Created", schema: z.object({ board: boardSchema }) },
  errors: [401, 403],
});

documentRoute({
  method: "get",
  path: "/api/v1/boards/{id}",
  operationId: "getBoard",
  summary: "Open a board with its active lists and cards, both in display order",
  tag: "Boards",
  params: boardIdParams,
  response: {
    status: 200,
    description: "The board",
    schema: z.object({ board: boardSchema, columns: z.array(columnSchema), cards: z.array(cardSchema) }),
  },
  errors: [401, 404],
});
