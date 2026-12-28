import { mkdirSync, writeFileSync } from "node:fs";
import { buildOpenApiDocument } from "@/server/http/openapi-document";

mkdirSync("openapi", { recursive: true });
writeFileSync("openapi/openapi.json", `${JSON.stringify(buildOpenApiDocument(), null, 2)}\n`);
console.log("wrote openapi/openapi.json");
