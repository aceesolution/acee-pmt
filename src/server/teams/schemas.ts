import { singleLineName } from "@/lib/single-line-name";
import { z } from "@/server/http/zod";

export const teamSchema = z.object({ id: z.uuid(), name: z.string() }).openapi("Team");
export const teamIdParams = z.object({ id: z.uuid() });
export const teamBody = z.object({ name: singleLineName(60) }).openapi("TeamInput");
