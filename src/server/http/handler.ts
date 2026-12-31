import { env } from "@/lib/env";
import { isBearerRequest } from "@/server/auth/bearer";
import { type SessionUser, getSessionUser } from "@/server/auth/session";
import { readBody } from "./body";
import { ApiError, errorResponse } from "./errors";
import type { z } from "./zod";

type Schemas = { body?: z.ZodType; query?: z.ZodType; params?: z.ZodType };
type Infer<T> = T extends z.ZodType ? z.infer<T> : undefined;

export type HandlerContext<S extends Schemas, A extends boolean> = {
  req: Request;
  user: A extends true ? SessionUser : SessionUser | null;
  body: Infer<S["body"]>;
  query: Infer<S["query"]>;
  params: Infer<S["params"]>;
};

type RouteContext = { params: Promise<Record<string, string | string[]>> };

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Wraps a Next.js route handler with: session lookup (cookie or bearer), CSRF origin check for
 * cookie-authenticated mutations, Zod parsing of params/query/body, and the shared error format.
 * Routes need a session unless `auth: false`. A public route that must answer while the database is
 * down can add `session: false` to skip the lookup; `user` is then always null.
 */
export function handler<S extends Schemas = Record<never, never>, A extends boolean = true>(
  options: S & { auth?: A; session?: false },
  fn: (ctx: HandlerContext<S, A>) => Promise<Response>,
) {
  return async (req: Request, context?: RouteContext): Promise<Response> => {
    try {
      assertSameOriginForCookieMutation(req);
      const user = options.session === false ? null : await getSessionUser(req.headers);
      if (options.auth !== false && !user) {
        throw new ApiError("UNAUTHENTICATED", "Log in to continue");
      }
      if (options.auth !== false) assertMadeForThisUser(req, user);
      const params = options.params ? parse(options.params, (await context?.params) ?? {}) : undefined;
      const query = options.query
        ? parse(options.query, Object.fromEntries(new URL(req.url).searchParams))
        : undefined;
      const body = options.body ? parse(options.body, await readJson(req)) : undefined;
      return await fn({ req, user, body, query, params } as HandlerContext<S, A>);
    } catch (err) {
      return errorResponse(err);
    }
  };
}

export function json(data: unknown, status = 200): Response {
  return Response.json(data, { status });
}

export function noContent(): Response {
  return new Response(null, { status: 204 });
}

function assertSameOriginForCookieMutation(req: Request): void {
  if (SAFE_METHODS.has(req.method)) return;
  if (isBearerRequest(req.headers)) return; // browsers never send these on their own
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(env().APP_URL).origin) {
    throw new ApiError("FORBIDDEN", "Cross-site request blocked");
  }
}

/**
 * A tab can still show the page of the last person after someone else logged in. The web app says
 * whose page it is, so that nothing is saved under the wrong name.
 */
function assertMadeForThisUser(req: Request, user: SessionUser | null): void {
  const madeFor = req.headers.get("x-page-user");
  if (madeFor && madeFor !== user?.id) {
    throw new ApiError("CONFLICT", "Someone else has logged in, so this was not saved. Check the page and try again.", {
      otherUser: true,
    });
  }
}

function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new ApiError("VALIDATION_FAILED", "Some fields are invalid", {
      issues: result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  return result.data;
}

async function readJson(req: Request): Promise<unknown> {
  try {
    return JSON.parse(new TextDecoder().decode(await readBody(req)));
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError("VALIDATION_FAILED", "Request body must be JSON");
  }
}
