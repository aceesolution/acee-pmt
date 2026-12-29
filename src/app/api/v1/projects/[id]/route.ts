import { handler, json } from "@/server/http/handler";
import { assertCan } from "@/server/permissions/permissions";
import { projectIdParams, updateProjectBody } from "@/server/projects/schemas";
import { updateProject } from "@/server/projects/service";

export const PATCH = handler({ params: projectIdParams, body: updateProjectBody }, async ({ user, params, body }) => {
  assertCan(user, "projects.manage");
  return json({ project: await updateProject(user, params.id, body) });
});
