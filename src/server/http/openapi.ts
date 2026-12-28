import { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import type { z } from "zod";
import { errorCodes } from "./errors";
import { z as zod } from "./zod";

export const registry = new OpenAPIRegistry();

registry.registerComponent("securitySchemes", "bearerAuth", {
  type: "http",
  scheme: "bearer",
  description: "Session token from the `set-auth-token` header of POST /api/auth/sign-in/email. Web uses a cookie instead.",
});

export const errorSchema = registry.register(
  "Error",
  zod.object({
    error: zod.object({
      code: zod.enum(errorCodes),
      message: zod.string(),
      details: zod.record(zod.string(), zod.unknown()),
    }),
  }),
);

/** The limiter sends the wait in the body; there is no Retry-After header. */
const rateLimitErrorSchema = registry.register(
  "RateLimitError",
  zod.object({
    error: zod.object({
      code: zod.literal("RATE_LIMITED"),
      message: zod.string(),
      details: zod.object({ retryAfterSeconds: zod.number().int() }),
    }),
  }),
);

const errorDescriptions: Record<number, string> = {
  401: "Not logged in (UNAUTHENTICATED)",
  403: "Not allowed (FORBIDDEN)",
  404: "Not found (NOT_FOUND)",
  409: "Conflicts with existing data (CONFLICT)",
  413: "Request body over 64 KB (PAYLOAD_TOO_LARGE)",
  422: "Invalid input (VALIDATION_FAILED)",
  429: "Too many attempts (RATE_LIMITED)",
  500: "Server error (INTERNAL)",
};

const CROSS_SITE_403 = "Not allowed, or a cross-site request without a bearer token (FORBIDDEN)";

type Method = "get" | "post" | "patch" | "put" | "delete";
type ResponseDoc = { status: number; description: string; schema?: z.ZodType };

const jsonContent = (schema: z.ZodType) => ({ "application/json": { schema } });

function responseObject({ description, schema }: ResponseDoc) {
  return schema ? { description, content: jsonContent(schema) } : { description };
}

/**
 * Documents one method of a route. `errors` lists what the route itself answers; what `handler()`
 * adds to it is filled in here: 422 for validated input, 413 for a body, the cross-site 403 and 500.
 */
export function documentRoute(route: {
  method: Method;
  path: string;
  operationId: string;
  summary: string;
  tag: string;
  auth?: boolean;
  params?: z.ZodObject;
  query?: z.ZodObject;
  body?: z.ZodType;
  response: ResponseDoc;
  /** Answers with a body of their own instead of the shared error. */
  otherResponses?: ResponseDoc[];
  errors: number[];
  /** `false` for a route that cannot fail with the shared 500. */
  internalError?: false;
}): void {
  const changesState = route.method !== "get";
  const statuses = new Set(route.errors);
  if (route.params || route.query || route.body) statuses.add(422);
  if (route.body) statuses.add(413);
  if (changesState) statuses.add(403);
  if (route.internalError !== false) statuses.add(500);

  const errors = [...statuses].map((status) => [
    status,
    responseObject({
      status,
      description: status === 403 && changesState ? CROSS_SITE_403 : errorDescriptions[status],
      schema: status === 429 ? rateLimitErrorSchema : errorSchema,
    }),
  ]);

  registry.registerPath({
    method: route.method,
    path: route.path,
    operationId: route.operationId,
    summary: route.summary,
    tags: [route.tag],
    security: route.auth === false ? [] : [{ bearerAuth: [] }],
    request: {
      params: route.params,
      query: route.query,
      body: route.body ? { required: true, content: jsonContent(route.body) } : undefined,
    },
    responses: Object.fromEntries([
      ...[route.response, ...(route.otherResponses ?? [])].map((r) => [r.status, responseObject(r)]),
      ...errors,
    ]),
  });
}
