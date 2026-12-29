import { roles } from "@/lib/roles";
import { singleLineName } from "@/lib/single-line-name";
import { idSchema } from "@/server/http/id-schema";
import { z } from "@/server/http/zod";

export const userSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    email: z.email(),
    role: z.enum(roles),
    teamId: z.uuid().nullable(),
    active: z.boolean(),
    image: z.string().nullable(),
    timeZone: z.string().nullable(),
  })
  .openapi("User");

export const userIdParams = z.object({ id: idSchema });

export const listUsersQuery = z.object({
  includeInactive: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
});

const timeZone = z.string().refine((tz) => {
  // Intl also takes bare offsets such as "+05:45" (with either minus sign), which are not IANA
  // names and ignore daylight saving.
  if (/^[+\-\u2212]/.test(tz)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}, "Unknown time zone");

export const updateUserBody = z
  .object({
    name: singleLineName(80).optional(),
    role: z.enum(roles).optional(),
    teamId: idSchema.nullable().optional(),
    active: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Send at least one field")
  .openapi("UpdateUser");

export const updateMeBody = z
  .object({
    name: singleLineName(80).optional(),
    timeZone: timeZone.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Send at least one field")
  .openapi("UpdateMe");
