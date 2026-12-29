import { handler, noContent } from "@/server/http/handler";
import { inviteIdParams } from "@/server/invites/schemas";
import { revokeInvite } from "@/server/invites/service";
import { assertCan } from "@/server/permissions/permissions";

export const DELETE = handler({ params: inviteIdParams }, async ({ user, params }) => {
  assertCan(user, "invites.manage");
  await revokeInvite(user, params.id);
  return noContent();
});
