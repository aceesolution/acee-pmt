import { OpenApiGeneratorV31 } from "@asteasolutions/zod-to-openapi";
import "@/server/health/openapi";
import "@/server/teams/openapi";
import "@/server/users/openapi";
import "@/server/projects/openapi";
import "@/server/boards/openapi";
import "@/server/columns/openapi";
import "@/server/cards/openapi";
import "@/server/invites/openapi";
import { registry } from "./openapi";

export function buildOpenApiDocument() {
  return new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: "3.1.0",
    info: {
      title: "Team Board API",
      version: "1.0.0",
      description: "Staff board API used by the web app and the Flutter apps. See docs/api-guide.md.",
    },
  });
}
