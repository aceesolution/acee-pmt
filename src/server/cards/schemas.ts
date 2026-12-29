import { singleLineName } from "@/lib/single-line-name";
import { idSchema } from "@/server/http/id-schema";
import { z } from "@/server/http/zod";

export const cardIdParams = z.object({ id: idSchema });

export const createCardBody = z
  .object({
    title: singleLineName(200),
    projectId: idSchema.nullable().default(null),
  })
  .openapi("CreateCard");

export const updateCardBody = z
  .object({
    version: z.int().min(1).openapi({ description: "The version of the card that was edited" }),
    title: singleLineName(200).optional(),
    projectId: idSchema.nullable().optional(),
  })
  .refine(({ title, projectId }) => title !== undefined || projectId !== undefined, "Send at least one field to change")
  .openapi("UpdateCard");
