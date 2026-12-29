import { documentRoute } from "@/server/http/openapi";
import { z } from "@/server/http/zod";

documentRoute({
  method: "get",
  path: "/api/v1/health",
  operationId: "getHealth",
  summary: "Health check (database reachable)",
  tag: "System",
  auth: false,
  response: { status: 200, description: "OK", schema: z.object({ status: z.literal("ok") }) },
  otherResponses: [
    { status: 503, description: "Database unreachable", schema: z.object({ status: z.literal("unavailable") }) },
  ],
  errors: [],
  internalError: false,
});
