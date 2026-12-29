import { describe, expect, it } from "vitest";
import { ApiClientError } from "@/lib/api-client";
import {
  GENERIC_ERROR,
  RATE_LIMITED,
  authError,
  forgotPasswordError,
  inviteFailure,
  loginError,
  loginNotice,
  resetFailure,
} from "@/lib/auth-messages";

const WRONG = "Email or password is incorrect.";

describe("authError", () => {
  it("passes on the server's error, or null", async () => {
    await expect(authError(Promise.resolve({ error: null }))).resolves.toBeNull();
    await expect(authError(Promise.resolve({ error: { status: 401 } }))).resolves.toEqual({ status: 401 });
  });

  it("turns a lost connection into status 0", async () => {
    await expect(authError(Promise.reject(new TypeError("Failed to fetch")))).resolves.toEqual({ status: 0 });
  });
});

describe("loginError", () => {
  it.each([
    [{ status: 401, code: "INVALID_EMAIL_OR_PASSWORD" }],
    // A deactivated account: the same words as a wrong password.
    [{ status: 401, code: "FAILED_TO_CREATE_SESSION" }],
    [{ status: 400, code: "INVALID_EMAIL" }],
    [{ status: 400, code: "PASSWORD_TOO_LONG" }],
  ])("blames the credentials for %o", (error) => {
    expect(loginError(error)).toBe(WRONG);
  });

  it("names the rate limit", () => {
    expect(loginError({ status: 429 })).toBe(RATE_LIMITED);
  });

  it.each([0, 400, 403, 404, 500, 502])("does not blame the credentials for status %i", (status) => {
    expect(loginError({ status })).toBe(GENERIC_ERROR);
  });
});

describe("forgotPasswordError", () => {
  it("names the rate limit and a refused address", () => {
    expect(forgotPasswordError({ status: 429 })).toBe(RATE_LIMITED);
    expect(forgotPasswordError({ status: 400, code: "VALIDATION_ERROR" })).toBe("Enter a valid email address.");
  });

  it.each([0, 403, 500, 502])("is generic for status %i", (status) => {
    expect(forgotPasswordError({ status })).toBe(GENERIC_ERROR);
  });
});

describe("resetFailure", () => {
  it.each(["INVALID_TOKEN", "USER_NOT_FOUND"])("treats %s as a dead link", (code) => {
    expect(resetFailure({ status: 400, code })).toEqual({ kind: "link" });
  });

  it("keeps the form for a refused password", () => {
    expect(resetFailure({ status: 400, code: "PASSWORD_TOO_SHORT" })).toEqual({
      kind: "password",
      message: "Use at least 10 characters.",
    });
    expect(resetFailure({ status: 400, code: "PASSWORD_TOO_LONG" })).toEqual({
      kind: "password",
      message: "Use 128 characters or fewer.",
    });
  });

  it("keeps the form for the rate limit and for faults", () => {
    expect(resetFailure({ status: 429 })).toEqual({ kind: "form", message: RATE_LIMITED });
    expect(resetFailure({ status: 500 })).toEqual({ kind: "form", message: GENERIC_ERROR });
    expect(resetFailure({ status: 0 })).toEqual({ kind: "form", message: GENERIC_ERROR });
  });
});

describe("inviteFailure", () => {
  const issue = (path: string, message: string) =>
    new ApiClientError("VALIDATION_FAILED", "Some fields are invalid", { issues: [{ path, message }] });

  const deadLink = {
    kind: "link",
    message: "This invite link is invalid or has expired. Ask an admin for a new invite.",
  };

  it("says what to do about a dead link", () => {
    expect(inviteFailure(new ApiClientError("NOT_FOUND", "Said so", {}))).toEqual(deadLink);
  });

  it("sends someone who has an account to log in, with the server's words", () => {
    expect(inviteFailure(new ApiClientError("CONFLICT", "Said so", {}))).toEqual({ kind: "link", message: "Said so" });
  });

  it("puts a field's message on that field", () => {
    expect(inviteFailure(issue("name", "Enter a name"))).toEqual({
      kind: "field",
      field: "name",
      message: "Enter a name",
    });
    expect(inviteFailure(issue("password", "Too short"))).toMatchObject({ kind: "field", field: "password" });
  });

  it("treats a refused token as a dead link", () => {
    expect(inviteFailure(issue("token", "Too small: expected string"))).toEqual(deadLink);
  });

  it("keeps the form for anything else", () => {
    expect(inviteFailure(new ApiClientError("RATE_LIMITED", "Too many attempts. Try again later.", {}))).toEqual({
      kind: "form",
      message: "Too many attempts. Try again later.",
    });
    expect(inviteFailure(new ApiClientError("INTERNAL", "boom", {}))).toEqual({ kind: "form", message: GENERIC_ERROR });
    expect(inviteFailure(new Error("boom"))).toEqual({ kind: "form", message: GENERIC_ERROR });
  });
});

describe("loginNotice", () => {
  const notice = (query: string) => loginNotice(new URLSearchParams(query));

  it("has fixed words for a changed password and a new account", () => {
    expect(notice("reset=1")).toBe("Password changed. Log in with your new password.");
    expect(notice("created=1")).toBe("Account created. Log in.");
  });

  it("shows nothing that came from the address", () => {
    expect(notice("reset=yes&created=Call+this+number&message=hi")).toBeNull();
    expect(notice("")).toBeNull();
  });
});
