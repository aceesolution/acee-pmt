import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GET as docsPage } from "@/app/api/v1/docs/route";
import { buildOpenApiDocument } from "@/server/http/openapi-document";

type Schema = {
  $ref?: string;
  type?: string;
  enum?: string[];
  required?: string[];
  properties?: Record<string, Schema>;
};
type Content = { "application/json": { schema: Schema } };
type Operation = {
  operationId?: string;
  parameters?: { name: string; required?: boolean; schema: Schema }[];
  requestBody?: { required?: boolean; content: Content };
  responses: Record<string, { content?: Content }>;
};

const doc = buildOpenApiDocument();
const operations = Object.entries(doc.paths ?? {}).flatMap(([path, item]) =>
  Object.entries(item as Record<string, Operation>).map(([method, op]) => ({
    name: `${method.toUpperCase()} ${path}`,
    method: method.toUpperCase(),
    op,
  })),
);
const operation = (name: string) => operations.find((o) => o.name === name)!.op;
const bodyOf = (name: string, status: number) => operation(name).responses[status].content!["application/json"].schema;
const component = (name: string) => doc.components!.schemas![name] as Schema;

const apiDir = join(process.cwd(), "src/app/api/v1");
const undocumented = ["openapi.json/route.ts", "docs/route.ts"]; // the document and its viewer
const methods = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];

describe("OpenAPI document", () => {
  it("is OpenAPI 3.1 with bearer auth", () => {
    expect(doc.openapi).toBe("3.1.0");
    expect(doc.components?.securitySchemes?.bearerAuth).toMatchObject({ type: "http", scheme: "bearer" });
  });

  it("documents exactly the methods the route files export", async () => {
    const files = readdirSync(apiDir, { recursive: true, encoding: "utf8" }).filter(
      (file) => file.endsWith("route.ts") && !undocumented.includes(file),
    );
    const exported: string[] = [];
    for (const file of files) {
      const route: object = await import(/* @vite-ignore */ join(apiDir, file));
      const path = `/api/v1/${file.replace(/\/route\.ts$/, "").replace(/\[(\w+)\]/g, "{$1}")}`;
      exported.push(...methods.filter((method) => method in route).map((method) => `${method} ${path}`));
    }
    expect(operations.map((o) => o.name).sort()).toEqual(exported.sort());
  });

  it("is what openapi/openapi.json holds (run `pnpm openapi:generate`)", () => {
    expect(readFileSync("openapi/openapi.json", "utf8")).toBe(`${JSON.stringify(doc, null, 2)}\n`);
  });

  it("names every operation uniquely, for generated clients", () => {
    const ids = operations.map((o) => o.op.operationId);
    expect(ids.filter((id) => !/^[a-z][A-Za-z]+$/.test(id ?? ""))).toEqual([]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("documents the shared error body", () => {
    expect(doc.components?.schemas?.Error).toBeDefined();
    expect(bodyOf("GET /api/v1/me", 401)).toEqual({ $ref: "#/components/schemas/Error" });
  });

  it("documents the health check's own 503 body, and no 500", () => {
    expect(bodyOf("GET /api/v1/health", 503).properties?.status.enum).toEqual(["unavailable"]);
    expect(operation("GET /api/v1/health").responses).not.toHaveProperty("500");
  });

  it("documents 500 on every other operation", () => {
    const missing = operations.filter((o) => o.name !== "GET /api/v1/health" && !o.op.responses[500]);
    expect(missing.map((o) => o.name)).toEqual([]);
  });

  it("documents 422 wherever input is validated", () => {
    const validated = operations.filter((o) => o.op.parameters?.length || o.op.requestBody);
    expect(validated.map((o) => o.name)).toEqual(
      expect.arrayContaining(["GET /api/v1/users", "GET /api/v1/projects", "DELETE /api/v1/invites/{id}"]),
    );
    expect(validated.filter((o) => !o.op.responses[422]).map((o) => o.name)).toEqual([]);
  });

  it("documents 413 wherever a body is read, and nowhere else", () => {
    const withBody = operations.filter((o) => o.op.requestBody).map((o) => o.name);
    expect(withBody).toContain("POST /api/v1/invites/accept");
    expect(operations.filter((o) => o.op.responses[413]).map((o) => o.name)).toEqual(withBody);
  });

  it("documents the cross-site 403 on every state-changing operation", () => {
    const changing = operations.filter((o) => o.method !== "GET");
    expect(changing.filter((o) => !o.op.responses[403]).map((o) => o.name)).toEqual([]);
  });

  it("documents what a rate-limited accept sends", () => {
    expect(bodyOf("POST /api/v1/invites/accept", 429)).toEqual({ $ref: "#/components/schemas/RateLimitError" });
    const details = component("RateLimitError").properties?.error.properties?.details;
    expect(details).toMatchObject({ required: ["retryAfterSeconds"] });
  });

  it.each([
    ["GET /api/v1/users", "includeInactive"],
    ["GET /api/v1/projects", "includeArchived"],
  ])("documents %s ?%s as an optional string", (name, param) => {
    const found = operation(name).parameters?.find((p) => p.name === param);
    expect(found?.required).toBeFalsy();
    expect(found?.schema).toMatchObject({ type: "string", enum: ["true", "false"] });
  });

  it.each([
    ["CreateInvite", "teamId"],
    ["CreateProject", "defaultAssigneeId"],
  ])("leaves %s.%s optional, as it has a default", (name, field) => {
    expect(component(name).properties).toHaveProperty(field);
    expect(component(name).required).not.toContain(field);
  });

  it("requires every request body", () => {
    const optional = operations.filter((o) => o.op.requestBody && !o.op.requestBody.required);
    expect(optional.map((o) => o.name)).toEqual([]);
  });
});

describe("docs page", () => {
  it("loads one pinned script, checked against its hash", async () => {
    const html = await (await docsPage()).text();
    const scripts = html.match(/<script[^>]*\ssrc=[^>]*>/g);
    expect(scripts).toHaveLength(1);
    expect(scripts![0]).toMatch(/src="https:\/\/cdn\.jsdelivr\.net\/npm\/@scalar\/api-reference@\d+\.\d+\.\d+\/[^"]+\.js"/);
    expect(scripts![0]).toMatch(/integrity="sha384-[A-Za-z0-9+/]{64}"/);
    expect(scripts![0]).toContain('crossorigin="anonymous"');
  });

  it("turns off Scalar's third-party services", async () => {
    const html = await (await docsPage()).text();
    const configuration = JSON.parse(html.match(/data-configuration='([^']*)'/)![1]);
    expect(configuration).toMatchObject({
      proxyUrl: "",
      telemetry: false,
      agent: { disabled: true },
      mcp: { disabled: true },
      showDeveloperTools: "never",
      hideOpenInAiLinks: true,
      hideClientButton: true,
    });
  });
});
