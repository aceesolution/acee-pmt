import { handler, json } from "@/server/http/handler";
import { assertCan } from "@/server/permissions/permissions";
import { updateUserBody, userIdParams } from "@/server/users/schemas";
import { updateUser } from "@/server/users/service";

export const PATCH = handler({ params: userIdParams, body: updateUserBody }, async ({ user, params, body }) => {
  assertCan(user, "users.manage");
  return json({ user: await updateUser(user, params.id, body) });
});
