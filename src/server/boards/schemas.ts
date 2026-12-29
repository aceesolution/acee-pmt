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

export const columnSchema = z
  .object({
    id: z.uuid(),
    boardId: z.uuid(),
    name: z.string(),
    isDone: z.boolean(),
    wipLimit: z.int().min(1).max(999).nullable(),
    archivedAt: z.iso.datetime().nullable(),
  })
  .openapi("Column");

export const cardSchema = z
  .object({
    id: z.uuid(),
    boardId: z.uuid(),
    columnId: z.uuid(),
    projectId: z.uuid().nullable(),
    title: z.string(),
    version: z.int(),
    createdBy: z.uuid(),
    completedAt: z.iso.datetime().nullable(),
    archivedAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .openapi("Card");

export const boardIdParams = z.object({ id: idSchema });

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

export const updateBoardBody = z
  .object({
    name: singleLineName(60).optional(),
    background: z.enum(boardBackgrounds).optional(),
    closed: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Send at least one field")
  .openapi("UpdateBoard");
