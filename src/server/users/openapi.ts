import { documentRoute } from "@/server/http/openapi";
import { z } from "@/server/http/zod";
import { listUsersQuery, updateMeBody, updateUserBody, userIdParams, userSchema } from "./schemas";

documentRoute({
  method: "get",
  path: "/api/v1/me",
  operationId: "getMe",
  summary: "The logged-in user",
  tag: "Users",
  response: { status: 200, description: "Current user", schema: z.object({ user: userSchema }) },
  errors: [401],
});

documentRoute({
  method: "patch",
  path: "/api/v1/me",
  operationId: "updateMe",
  summary: "Update own name or time zone",
  tag: "Users",
  body: updateMeBody,
  response: { status: 200, description: "Updated", schema: z.object({ user: userSchema }) },
  errors: [401],
});

documentRoute({
  method: "get",
  path: "/api/v1/users",
  operationId: "listUsers",
  summary: "List users (includeInactive=true is admin only)",
  tag: "Users",
  query: listUsersQuery,
  response: { status: 200, description: "Users", schema: z.object({ users: z.array(userSchema) }) },
  errors: [401, 403],
});

documentRoute({
  method: "patch",
  path: "/api/v1/users/{id}",
  operationId: "updateUser",
  summary: "Change a user's name, role, team or active status (admin)",
  tag: "Users",
  params: userIdParams,
  body: updateUserBody,
  response: { status: 200, description: "Updated", schema: z.object({ user: userSchema }) },
  errors: [401, 403, 404],
});
