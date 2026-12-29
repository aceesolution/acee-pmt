import { handler, json } from "@/server/http/handler";
import { assertCan } from "@/server/permissions/permissions";
import { createProjectBody, listProjectsQuery } from "@/server/projects/schemas";
import { createProject, listProjects } from "@/server/projects/service";

export const GET = handler({ query: listProjectsQuery }, async ({ user, query }) => {
  assertCan(user, "projects.view");
  return json({ projects: await listProjects({ includeArchived: query.includeArchived }) });
});

export const POST = handler({ body: createProjectBody }, async ({ user, body }) => {
  assertCan(user, "projects.manage");
  return json({ project: await createProject(user, body) }, 201);
});
