import { singleLineName } from "@/lib/single-line-name";
import { idSchema } from "@/server/http/id-schema";
import { z } from "@/server/http/zod";

export const cardIdParams = z.object({ id: idSchema });

const title = singleLineName(200, "Enter a title");

export const createCardBody = z
  .object({
    title,
    projectId: idSchema.nullable().default(null),
  })
  .openapi("CreateCard");

const version = z.int().min(1).openapi({ description: "The version of the card that was edited" });

export const updateCardBody = z
  .object({
    version,
    title: title.optional(),
    projectId: idSchema.nullable().optional(),
    archived: z.boolean().optional(),
  })
  .refine(
    ({ title, projectId, archived }) => title !== undefined || projectId !== undefined || archived !== undefined,
    "Send at least one field to change",
  )
  .openapi("UpdateCard");

export const moveCardBody = z
  .object({
    version,
    columnId: idSchema.openapi({ description: "The list it goes to; it may be the list it is in" }),
    afterCardId: idSchema.nullable().openapi({ description: "The card it comes after; null puts it at the top" }),
  })
  .openapi("MoveCard");
