import { ApiError } from "@/server/http/errors";
import { handler, json } from "@/server/http/handler";
import { assertCan, can } from "@/server/permissions/permissions";
import { listUsersQuery } from "@/server/users/schemas";
import { listUsers } from "@/server/users/service";

export const GET = handler({ query: listUsersQuery }, async ({ user, query }) => {
  assertCan(user, "users.view");
  if (query.includeInactive && !can(user, "users.manage")) {
    throw new ApiError("FORBIDDEN", "Only admins can see deactivated users");
  }
  return json({ users: await listUsers({ includeInactive: query.includeInactive }) });
});
