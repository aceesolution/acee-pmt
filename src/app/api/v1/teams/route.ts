import { handler, json } from "@/server/http/handler";
import { assertCan } from "@/server/permissions/permissions";
import { teamBody } from "@/server/teams/schemas";
import { createTeam, listTeams } from "@/server/teams/service";

export const GET = handler({}, async ({ user }) => {
  assertCan(user, "teams.view");
  return json({ teams: await listTeams() });
});

export const POST = handler({ body: teamBody }, async ({ user, body }) => {
  assertCan(user, "teams.manage");
  return json({ team: await createTeam(user, body.name) }, 201);
});
