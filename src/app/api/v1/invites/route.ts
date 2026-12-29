import { handler, json } from "@/server/http/handler";
import { createInviteBody } from "@/server/invites/schemas";
import { createInvite, listPendingInvites } from "@/server/invites/service";
import { assertCan } from "@/server/permissions/permissions";

export const GET = handler({}, async ({ user }) => {
  assertCan(user, "invites.manage");
  return json({ invites: await listPendingInvites() });
});

export const POST = handler({ body: createInviteBody }, async ({ user, body }) => {
  assertCan(user, "invites.manage");
  return json({ invite: await createInvite(user, body) }, 201);
});
