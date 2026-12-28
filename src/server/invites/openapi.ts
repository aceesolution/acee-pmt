import { documentRoute } from "@/server/http/openapi";
import { z } from "@/server/http/zod";
import { acceptInviteBody, acceptedUserSchema, createInviteBody, inviteIdParams, inviteSchema } from "./schemas";

documentRoute({
  method: "get",
  path: "/api/v1/invites",
  operationId: "listInvites",
  summary: "List pending invites (admin)",
  tag: "Invites",
  response: { status: 200, description: "Pending invites", schema: z.object({ invites: z.array(inviteSchema) }) },
  errors: [401, 403],
});

documentRoute({
  method: "post",
  path: "/api/v1/invites",
  operationId: "createInvite",
  summary: "Invite someone by email (admin). Replaces any pending invite for that email.",
  tag: "Invites",
  body: createInviteBody,
  response: { status: 201, description: "Invite created and emailed", schema: z.object({ invite: inviteSchema }) },
  errors: [401, 403, 409],
});

documentRoute({
  method: "delete",
  path: "/api/v1/invites/{id}",
  operationId: "revokeInvite",
  summary: "Revoke a pending invite (admin)",
  tag: "Invites",
  params: inviteIdParams,
  response: { status: 204, description: "Revoked" },
  errors: [401, 403, 404],
});

documentRoute({
  method: "post",
  path: "/api/v1/invites/accept",
  operationId: "acceptInvite",
  summary: "Accept an invite and create the account (public). Then sign in normally.",
  tag: "Invites",
  auth: false,
  body: acceptInviteBody,
  response: { status: 201, description: "Account created", schema: z.object({ user: acceptedUserSchema }) },
  errors: [404, 409, 429],
});
