import { OpenAPIRegistry, OpenApiGeneratorV31 } from "@asteasolutions/zod-to-openapi";
import { describe, expect, it } from "vitest";
import { idSchema } from "@/server/http/id-schema";
import { z } from "@/server/http/zod";
import { teamIdParams } from "@/server/teams/schemas";
import { updateUserBody, userIdParams } from "@/server/users/schemas";

const ID = "3f2b8c1e-9a4d-4e7b-8c2a-1d5f6a7b8c9d";
const UPPER = ID.toUpperCase();

describe("idSchema", () => {
  it.each([
    ["lower case", ID],
    ["upper case", UPPER],
    ["mixed case", ID.slice(0, 18).toUpperCase() + ID.slice(18)],
  ])("returns a UUID in %s in lower case", (_label, input) => {
    expect(idSchema.parse(input)).toBe(ID);
  });

  it.each([
    ["a word", "not-a-uuid"],
    ["an empty string", ""],
    ["a UUID with spaces around it", ` ${ID} `],
    ["null", null],
    ["a number", 5],
  ])("rejects %s", (_label, input) => {
    expect(idSchema.safeParse(input).success).toBe(false);
  });

  it("is used for the incoming ids of teams and users", () => {
    expect(teamIdParams.parse({ id: UPPER })).toEqual({ id: ID });
    expect(userIdParams.parse({ id: UPPER })).toEqual({ id: ID });
    expect(updateUserBody.parse({ teamId: UPPER })).toEqual({ teamId: ID });
    expect(updateUserBody.parse({ teamId: null })).toEqual({ teamId: null });
  });

  it("is described in OpenAPI as a uuid string", () => {
    const registry = new OpenAPIRegistry();
    registry.register(
      "Ids",
      z.object({
        plain: idSchema,
        nullable: idSchema.nullable(),
        optional: idSchema.optional(),
        defaulted: idSchema.nullable().default(null),
      }),
    );
    const document = new OpenApiGeneratorV31(registry.definitions).generateComponents();
    expect(document.components?.schemas?.Ids).toMatchObject({
      properties: {
        plain: { type: "string", format: "uuid" },
        nullable: { type: ["string", "null"], format: "uuid" },
        optional: { type: "string", format: "uuid" },
        defaulted: { type: ["string", "null"], format: "uuid", default: null },
      },
      required: ["plain", "nullable"],
    });
  });
});
