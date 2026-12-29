import { singleLineName } from "@/lib/single-line-name";
import { idSchema } from "@/server/http/id-schema";
import { z } from "@/server/http/zod";

export const columnIdParams = z.object({ id: idSchema });

export const createColumnBody = z.object({ name: singleLineName(60) }).openapi("CreateColumn");

export const updateColumnBody = z
  .object({
    name: singleLineName(60).optional(),
    wipLimit: z.int().min(1).max(999).nullable().optional().openapi({ description: "null removes the limit" }),
    archived: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Send at least one field")
  .openapi("UpdateColumn");
