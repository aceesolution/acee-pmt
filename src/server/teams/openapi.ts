import { documentRoute } from "@/server/http/openapi";
import { z } from "@/server/http/zod";
import { teamBody, teamIdParams, teamSchema } from "./schemas";

documentRoute({
  method: "get",
  path: "/api/v1/teams",
  operationId: "listTeams",
  summary: "List teams",
  tag: "Teams",
  response: { status: 200, description: "Teams", schema: z.object({ teams: z.array(teamSchema) }) },
  errors: [401],
});

documentRoute({
  method: "post",
  path: "/api/v1/teams",
  operationId: "createTeam",
  summary: "Create a team (admin)",
  tag: "Teams",
  body: teamBody,
  response: { status: 201, description: "Created", schema: z.object({ team: teamSchema }) },
  errors: [401, 403, 409],
});

documentRoute({
  method: "patch",
  path: "/api/v1/teams/{id}",
  operationId: "renameTeam",
  summary: "Rename a team (admin)",
  tag: "Teams",
  params: teamIdParams,
  body: teamBody,
  response: { status: 200, description: "Updated", schema: z.object({ team: teamSchema }) },
  errors: [401, 403, 404, 409],
});
