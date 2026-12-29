import { documentRoute } from "@/server/http/openapi";
import { z } from "@/server/http/zod";
import {
  boardIdParams, boardSchema, cardSchema, columnSchema, createBoardBody, listBoardsQuery, updateBoardBody,
} from "./schemas";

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

documentRoute({
  method: "patch",
  path: "/api/v1/boards/{id}",
  operationId: "updateBoard",
  summary: "Rename, recolour, close or reopen a board (admin, or lead of the team)",
  tag: "Boards",
  params: boardIdParams,
  body: updateBoardBody,
  response: { status: 200, description: "Updated", schema: z.object({ board: boardSchema }) },
  errors: [401, 403, 404, 409],
});

documentRoute({
  method: "put",
  path: "/api/v1/boards/{id}/star",
  operationId: "starBoard",
  summary: "Star a board for the signed-in user",
  tag: "Boards",
  params: boardIdParams,
  response: { status: 204, description: "Starred, or already was" },
  errors: [401, 403, 404],
});

documentRoute({
  method: "delete",
  path: "/api/v1/boards/{id}/star",
  operationId: "unstarBoard",
  summary: "Remove the signed-in user's star from a board",
  tag: "Boards",
  params: boardIdParams,
  response: { status: 204, description: "Not starred" },
  errors: [401, 403, 404],
});

documentRoute({
  method: "get",
  path: "/api/v1/boards/{id}/archived",
  operationId: "getBoardArchive",
  summary: "The archived lists and cards of a board, the last archived first",
  tag: "Boards",
  params: boardIdParams,
  response: {
    status: 200,
    description: "The archive",
    schema: z.object({ columns: z.array(columnSchema), cards: z.array(cardSchema) }),
  },
  errors: [401, 404],
});
