import { describe, expect, it } from "vitest";
import { passwordProblem } from "@/lib/password-policy";

const problem = (password: string, confirm = password) => passwordProblem(password, confirm);

describe("passwordProblem", () => {
  it("accepts both ends of the range", () => {
    expect(problem("x".repeat(10))).toBeNull();
    expect(problem("x".repeat(128))).toBeNull();
  });

  it("refuses a short password", () => {
    expect(problem("x".repeat(9))).toEqual({ field: "password", message: "Use at least 10 characters." });
  });

  it("refuses a long password", () => {
    expect(problem("x".repeat(129))).toEqual({ field: "password", message: "Use 128 characters or fewer." });
  });

  it("refuses a mismatch, on the second field", () => {
    expect(problem("x".repeat(12), "y".repeat(12))).toEqual({
      field: "confirm",
      message: "The passwords don't match.",
    });
  });
});
