import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "@/lib/password-policy";
import { roleRequiresTeam, roles } from "@/lib/roles";
import { singleLineName } from "@/lib/single-line-name";
import { idSchema } from "@/server/http/id-schema";
import { z } from "@/server/http/zod";

export const inviteSchema = z
  .object({
    id: z.uuid(),
    email: z.email(),
    role: z.enum(roles),
    teamId: z.uuid().nullable(),
    expiresAt: z.iso.datetime(),
    createdAt: z.iso.datetime(),
    expired: z.boolean(),
  })
  .openapi("Invite");

export const inviteIdParams = z.object({ id: idSchema });

export const createInviteBody = z
  .object({
    email: z.email().max(254),
    role: z.enum(roles),
    teamId: idSchema.nullable().default(null),
  })
  .superRefine((value, ctx) => {
    if (roleRequiresTeam(value.role) && !value.teamId) {
      ctx.addIssue({ code: "custom", path: ["teamId"], message: "Team leads and members need a team" });
    }
  })
  .openapi("CreateInvite");

export const acceptInviteBody = z
  .object({
    token: z.string().min(20).max(200),
    name: singleLineName(80),
    password: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH),
  })
  .openapi("AcceptInvite");

export const acceptedUserSchema = z
  .object({ id: z.uuid(), email: z.email(), name: z.string() })
  .openapi("AcceptedUser");
