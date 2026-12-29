import { boardBackgrounds } from "@/lib/board-backgrounds";
import { singleLineName } from "@/lib/single-line-name";
import { idSchema } from "@/server/http/id-schema";
import { z } from "@/server/http/zod";

export const boardSchema = z
  .object({
    id: z.uuid(),
    teamId: z.uuid(),
    name: z.string(),
    background: z.enum(boardBackgrounds),
    closedAt: z.iso.datetime().nullable(),
    starred: z.boolean().openapi({ description: "Whether the signed-in user starred it" }),
  })
  .openapi("Board");

export const listBoardsQuery = z.object({
  includeClosed: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
});

export const createBoardBody = z
  .object({
    teamId: idSchema,
    name: singleLineName(60),
    background: z.enum(boardBackgrounds).default("green"),
  })
  .openapi("CreateBoard");
