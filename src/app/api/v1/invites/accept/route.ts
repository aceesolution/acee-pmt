import { handler, json } from "@/server/http/handler";
import { clientIp } from "@/server/http/rate-limit";
import { acceptLimiter } from "@/server/invites/accept-limiter";
import { acceptInviteBody } from "@/server/invites/schemas";
import { acceptInvite } from "@/server/invites/service";

export const POST = handler({ auth: false, body: acceptInviteBody }, async ({ req, body }) => {
  acceptLimiter.check(clientIp(req));
  return json({ user: await acceptInvite(body) }, 201);
});
