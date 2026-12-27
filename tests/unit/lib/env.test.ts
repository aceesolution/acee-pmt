import { describe, expect, it } from "vitest";
import { parseEnv } from "@/lib/env";

const valid = {
  DATABASE_URL: "postgres://u:p@localhost:5432/db",
  APP_URL: "http://localhost:3000",
  BETTER_AUTH_SECRET: "x".repeat(32),
  SMTP_HOST: "localhost",
  SMTP_PORT: "1025",
  MAIL_FROM: "Team Board <noreply@localhost>",
};

describe("parseEnv", () => {
  it("parses a valid environment and applies defaults", () => {
    const env = parseEnv(valid);
    expect(env.SMTP_PORT).toBe(1025);
    expect(env.SMTP_SECURE).toBe(false);
    expect(env.SMTP_USER).toBeUndefined();
  });

  it("treats empty SMTP credentials as missing", () => {
    const env = parseEnv({ ...valid, SMTP_USER: "", SMTP_PASSWORD: "" });
    expect(env.SMTP_USER).toBeUndefined();
    expect(env.SMTP_PASSWORD).toBeUndefined();
  });

  it("parses SMTP_SECURE=true", () => {
    expect(parseEnv({ ...valid, SMTP_SECURE: "true" }).SMTP_SECURE).toBe(true);
  });

  it("rejects a short auth secret and names the variable", () => {
    expect(() => parseEnv({ ...valid, BETTER_AUTH_SECRET: "short" })).toThrow(/BETTER_AUTH_SECRET/);
  });

  it("rejects a missing DATABASE_URL", () => {
    expect(() => parseEnv({ ...valid, DATABASE_URL: undefined })).toThrow(/DATABASE_URL/);
  });

  it("rejects an APP_URL without an http protocol", () => {
    expect(() => parseEnv({ ...valid, APP_URL: "localhost:3000" })).toThrow(/APP_URL/);
  });

  it("normalises APP_URL to its origin", () => {
    expect(parseEnv({ ...valid, APP_URL: "http://localhost:3000/" }).APP_URL).toBe("http://localhost:3000");
  });

  it("rejects a DATABASE_URL that is not postgres", () => {
    expect(() => parseEnv({ ...valid, DATABASE_URL: "mysql://u:p@localhost:3306/db" })).toThrow(/DATABASE_URL/);
  });

  it("rejects the placeholder secret from .env.example", () => {
    const placeholder = "change-me-to-a-random-string-of-at-least-32-characters";
    expect(() => parseEnv({ ...valid, BETTER_AUTH_SECRET: placeholder })).toThrow(/openssl rand -base64 48/);
  });

  it("rejects an SMTP user without a password", () => {
    expect(() => parseEnv({ ...valid, SMTP_USER: "mailer" })).toThrow(/SMTP_USER and SMTP_PASSWORD/);
  });

  it("rejects an SMTP password without a user", () => {
    expect(() => parseEnv({ ...valid, SMTP_PASSWORD: "secret" })).toThrow(/SMTP_USER and SMTP_PASSWORD/);
  });

  it("accepts SMTP credentials given together", () => {
    const env = parseEnv({ ...valid, SMTP_USER: "mailer", SMTP_PASSWORD: "secret" });
    expect(env.SMTP_USER).toBe("mailer");
    expect(env.SMTP_PASSWORD).toBe("secret");
  });

  it("rejects an SMTP_PORT above 65535", () => {
    expect(() => parseEnv({ ...valid, SMTP_PORT: "99999" })).toThrow(/SMTP_PORT/);
  });
});
