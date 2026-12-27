import { handler, json } from "@/server/http/handler";
import { updateMeBody } from "@/server/users/schemas";
import { getUser, updateMe } from "@/server/users/service";

export const GET = handler({}, async ({ user }) => json({ user: await getUser(user.id) }));

export const PATCH = handler({ body: updateMeBody }, async ({ user, body }) => {
  return json({ user: await updateMe(user.id, body) });
});
