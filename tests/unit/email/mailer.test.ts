import nodemailer from "nodemailer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createSmtpMailer } from "@/server/email/mailer";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("createSmtpMailer", () => {
  it("gives up on an SMTP server that does not answer", () => {
    vi.stubEnv("DATABASE_URL", "postgres://u:p@localhost:5432/db");
    vi.stubEnv("APP_URL", "http://localhost:3000");
    vi.stubEnv("BETTER_AUTH_SECRET", "unit-test-secret-unit-test-secret-unit");
    vi.stubEnv("SMTP_HOST", "localhost");
    vi.stubEnv("SMTP_PORT", "1025");
    vi.stubEnv("SMTP_SECURE", "false");
    vi.stubEnv("SMTP_USER", "");
    vi.stubEnv("SMTP_PASSWORD", "");
    vi.stubEnv("MAIL_FROM", "noreply@test.local");
    const createTransport = vi.spyOn(nodemailer, "createTransport");

    createSmtpMailer();

    expect(createTransport).toHaveBeenCalledWith(
      expect.objectContaining({ connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 30_000 }),
    );
  });
});
