import { buildOpenApiDocument } from "@/server/http/openapi-document";

export const GET = () => Response.json(buildOpenApiDocument());
