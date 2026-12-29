import { DrizzleQueryError } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { ApiError, errorResponse } from "@/server/http/errors";

describe("errorResponse", () => {
  it("maps each code to its HTTP status", () => {
    const cases = [
      ["UNAUTHENTICATED", 401],
      ["FORBIDDEN", 403],
      ["NOT_FOUND", 404],
      ["CONFLICT", 409],
      ["PAYLOAD_TOO_LARGE", 413],
      ["VALIDATION_FAILED", 422],
      ["RATE_LIMITED", 429],
      ["INTERNAL", 500],
    ] as const;
    for (const [code, status] of cases) {
      expect(errorResponse(new ApiError(code, "x")).status).toBe(status);
    }
  });

  it("returns the shared error body", async () => {
    const res = errorResponse(new ApiError("CONFLICT", "Already exists", { field: "name" }));
    expect(await res.json()).toEqual({
      error: { code: "CONFLICT", message: "Already exists", details: { field: "name" } },
    });
  });

  it("hides the message of unexpected errors", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = errorResponse(new Error("database password is hunter2"));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error.code).toBe("INTERNAL");
    expect(JSON.stringify(body)).not.toContain("hunter2");
    spy.mockRestore();
  });

  it("logs a database error without its query parameters", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const cause = Object.assign(new Error("connection lost"), { code: "08006" });
    errorResponse(new DrizzleQueryError("insert into t values ($1)", ["secret-hash"], cause));
    expect(spy.mock.calls).toEqual([
      ["request failed", { message: "connection lost", code: "08006", stack: cause.stack }],
    ]);
    expect(JSON.stringify(spy.mock.calls)).not.toContain("secret-hash");
    spy.mockRestore();
  });
});
