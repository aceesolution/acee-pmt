import { singleLineName } from "@/lib/single-line-name";
import { idSchema } from "@/server/http/id-schema";
import { z } from "@/server/http/zod";

export const teamSchema = z.object({ id: z.uuid(), name: z.string() }).openapi("Team");
export const teamIdParams = z.object({ id: idSchema });
export const teamBody = z.object({ name: singleLineName(60) }).openapi("TeamInput");
