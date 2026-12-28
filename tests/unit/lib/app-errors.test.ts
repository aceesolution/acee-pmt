import { describe, expect, it } from "vitest";
import { ApiClientError, GENERIC_ERROR } from "@/lib/api-client";
import { LOGOUT_FAILED, actionFailure, logOut } from "@/lib/app-errors";

describe("actionFailure", () => {
  it("treats a 401 as an expired session", () => {
    expect(actionFailure(new ApiClientError("UNAUTHENTICATED", "Log in to continue", {}))).toEqual({
      kind: "signed-out",
    });
  });

  it("shows a 403 rather than leaving the page", () => {
    expect(actionFailure(new ApiClientError("FORBIDDEN", "You don't have permission to do this", {}))).toEqual({
      kind: "message",
      message: "You don't have permission to do this",
    });
  });

  it("shows the first field message with its field, and a generic one for anything unknown", () => {
    const invalid = new ApiClientError("VALIDATION_FAILED", "Some fields are invalid", {
      issues: [{ path: "name", message: "Use 60 characters or fewer" }],
    });
    expect(actionFailure(invalid)).toEqual({ kind: "message", message: "Use 60 characters or fewer", field: "name" });
    expect(actionFailure(new TypeError("x"))).toEqual({ kind: "message", message: GENERIC_ERROR });
  });
});

describe("logOut", () => {
  it("is null once the session has ended", async () => {
    await expect(logOut(async () => ({ error: null }))).resolves.toBeNull();
  });

  it("fails when the server refuses", async () => {
    await expect(logOut(async () => ({ error: { status: 500 } }))).resolves.toBe(LOGOUT_FAILED);
  });

  it("fails when there is no connection", async () => {
    await expect(logOut(() => Promise.reject(new TypeError("fetch failed")))).resolves.toBe(LOGOUT_FAILED);
  });
});
