import { documentRoute } from "@/server/http/openapi";
import { z } from "@/server/http/zod";
import { createProjectBody, listProjectsQuery, projectIdParams, projectSchema, updateProjectBody } from "./schemas";

documentRoute({
  method: "get",
  path: "/api/v1/projects",
  operationId: "listProjects",
  summary: "List client projects",
  tag: "Projects",
  query: listProjectsQuery,
  response: { status: 200, description: "Projects", schema: z.object({ projects: z.array(projectSchema) }) },
  errors: [401],
});

documentRoute({
  method: "post",
  path: "/api/v1/projects",
  operationId: "createProject",
  summary: "Create a client project (admin)",
  tag: "Projects",
  body: createProjectBody,
  response: { status: 201, description: "Created", schema: z.object({ project: projectSchema }) },
  errors: [401, 403],
});

documentRoute({
  method: "patch",
  path: "/api/v1/projects/{id}",
  operationId: "updateProject",
  summary: "Update or archive a client project (admin)",
  tag: "Projects",
  params: projectIdParams,
  body: updateProjectBody,
  response: { status: 200, description: "Updated", schema: z.object({ project: projectSchema }) },
  errors: [401, 403, 404],
});
