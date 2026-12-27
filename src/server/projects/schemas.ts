import { singleLineName } from "@/lib/single-line-name";
import { idSchema } from "@/server/http/id-schema";
import { z } from "@/server/http/zod";

export const projectSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    clientName: z.string(),
    teamId: z.uuid(),
    defaultAssigneeId: z.uuid().nullable(),
    archivedAt: z.iso.datetime().nullable(),
  })
  .openapi("Project");

export const projectIdParams = z.object({ id: idSchema });

export const listProjectsQuery = z.object({
  includeArchived: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
});

export const createProjectBody = z
  .object({
    name: singleLineName(100),
    clientName: singleLineName(100),
    teamId: idSchema,
    defaultAssigneeId: idSchema.nullable().default(null),
  })
  .openapi("CreateProject");

export const updateProjectBody = z
  .object({
    name: singleLineName(100).optional(),
    clientName: singleLineName(100).optional(),
    teamId: idSchema.optional(),
    defaultAssigneeId: idSchema.nullable().optional(),
    archived: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Send at least one field")
  .openapi("UpdateProject");
