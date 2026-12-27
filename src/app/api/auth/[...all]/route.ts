import { toNextJsHandler } from "better-auth/next-js";
import { getAuth } from "@/server/auth/auth";
import { errorResponse } from "@/server/http/errors";

// Better Auth answers its own API errors and throws the rest; see `onAPIError` in its settings.
export const GET = (req: Request) => toNextJsHandler(getAuth()).GET(req).catch(errorResponse);
export const POST = (req: Request) => toNextJsHandler(getAuth()).POST(req).catch(errorResponse);
