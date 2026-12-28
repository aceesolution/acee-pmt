import { toNextJsHandler } from "better-auth/next-js";
import { getAuth } from "@/server/auth/auth";
import { readBody } from "@/server/http/body";
import { errorResponse } from "@/server/http/errors";

// Better Auth answers its own API errors and throws the rest; see `onAPIError` in its settings.
export const GET = (req: Request) => toNextJsHandler(getAuth()).GET(req).catch(errorResponse);
export const POST = (req: Request) =>
  withLimitedBody(req)
    .then((limited) => toNextJsHandler(getAuth()).POST(limited))
    .catch(errorResponse);

/** Better Auth reads a body of any size, so it gets a copy of the request with a body already read. */
async function withLimitedBody(req: Request): Promise<Request> {
  if (!req.body) return req;
  return new Request(req.url, { method: req.method, headers: req.headers, body: await readBody(req) });
}
