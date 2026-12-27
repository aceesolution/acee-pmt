import { describe, expect, it } from "vitest";
import { isForeignKeyViolation, isUniqueViolation } from "@/db/errors";

describe("database error helpers", () => {
  it("detects a unique violation on the error itself", () => {
    expect(isUniqueViolation({ code: "23505" })).toBe(true);
  });

  it("detects a unique violation wrapped by Drizzle in `cause`", () => {
    expect(isUniqueViolation({ cause: { code: "23505" } })).toBe(true);
  });

  it("detects a foreign key violation", () => {
    expect(isForeignKeyViolation({ cause: { code: "23503" } })).toBe(true);
  });

  it("returns false for other errors and non-objects", () => {
    expect(isUniqueViolation(new Error("boom"))).toBe(false);
    expect(isUniqueViolation(null)).toBe(false);
  });
});
