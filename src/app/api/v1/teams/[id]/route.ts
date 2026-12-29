import { handler, json } from "@/server/http/handler";
import { assertCan } from "@/server/permissions/permissions";
import { teamBody, teamIdParams } from "@/server/teams/schemas";
import { renameTeam } from "@/server/teams/service";

export const PATCH = handler({ params: teamIdParams, body: teamBody }, async ({ user, params, body }) => {
  assertCan(user, "teams.manage");
  return json({ team: await renameTeam(user, params.id, body.name) });
});
