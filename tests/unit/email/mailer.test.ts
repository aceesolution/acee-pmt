import { createServer, type AddressInfo, type Server } from "node:net";
import nodemailer from "nodemailer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let server: Server | undefined;

beforeEach(() => {
  vi.stubEnv("DATABASE_URL", "postgres://u:p@localhost:5432/db");
  vi.stubEnv("APP_URL", "http://localhost:3000");
  vi.stubEnv("BETTER_AUTH_SECRET", "unit-test-secret-unit-test-secret-unit");
  vi.stubEnv("SMTP_HOST", "localhost");
  vi.stubEnv("SMTP_PORT", "1025");
  vi.stubEnv("SMTP_SECURE", "false");
  vi.stubEnv("SMTP_USER", "");
  vi.stubEnv("SMTP_PASSWORD", "");
  vi.stubEnv("MAIL_FROM", "Team Board <noreply@test.local>");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  server?.close();
  server = undefined;
});

/** Loaded again each time, because env() keeps the first settings it reads. */
async function createSmtpMailer() {
  vi.resetModules();
  return (await import("@/server/email/mailer")).createSmtpMailer();
}

function stubLogin() {
  vi.stubEnv("SMTP_USER", "mail-user");
  vi.stubEnv("SMTP_PASSWORD", "mail-password");
}

const message = { kind: "reset" as const, to: "a@x.com", subject: "Hi", text: "Hello", html: "<p>Hello</p>" };

/** An SMTP server without encryption that offers a login. Resolves to everything it receives. */
async function plainSmtpServer({ greeting = "220 ready\r\n" } = {}) {
  const received: string[] = [];
  server = createServer((socket) => {
    let inData = false;
    socket.on("error", () => {});
    if (greeting) socket.write(greeting);
    socket.on("data", (chunk) => {
      const text = chunk.toString();
      received.push(text);
      if (inData) {
        if (!received.join("").endsWith("\r\n.\r\n")) return;
        inData = false;
        socket.write("250 accepted\r\n");
      } else if (text.startsWith("EHLO")) socket.write("250-test\r\n250 AUTH PLAIN LOGIN\r\n");
      else if (text.startsWith("AUTH")) socket.write("235 welcome\r\n");
      else if (text.startsWith("DATA")) {
        inData = true;
        socket.write("354 go on\r\n");
      } else socket.write("250 ok\r\n");
    });
  });
  const listening = server;
  await new Promise<void>((resolve) => listening.listen(0, "127.0.0.1", resolve));
  vi.stubEnv("SMTP_HOST", "127.0.0.1");
  vi.stubEnv("SMTP_PORT", String((listening.address() as AddressInfo).port));
  return received;
}

describe("createSmtpMailer", () => {
  it("gives up on an SMTP server that does not answer", async () => {
    const createTransport = vi.spyOn(nodemailer, "createTransport");

    await createSmtpMailer();

    expect(createTransport).toHaveBeenCalledWith(
      expect.objectContaining({ connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 30_000 }),
    );
  });

  it.each([true, false])("passes the login and SMTP_SECURE=%s from the settings", async (secure) => {
    stubLogin();
    vi.stubEnv("SMTP_SECURE", String(secure));
    const createTransport = vi.spyOn(nodemailer, "createTransport");

    await createSmtpMailer();

    expect(createTransport).toHaveBeenCalledWith(
      expect.objectContaining({ secure, auth: { user: "mail-user", pass: "mail-password" } }),
    );
  });

  it("sends nothing private to a server that takes a login but offers no encryption", async () => {
    stubLogin();
    const received = await plainSmtpServer();

    await expect((await createSmtpMailer()).send(message, "job-1")).rejects.toMatchObject({ code: expect.any(String) });

    expect(received.join("")).not.toMatch(/AUTH|MAIL FROM|Hello/);
  });

  it("sends without encryption when there is no login, as to a local Mailpit", async () => {
    const received = await plainSmtpServer();

    await (await createSmtpMailer()).send(message, "job-1");

    expect(received.join("")).toContain("Hello");
  });

  it.each(["Team Board <noreply@test.local>", "noreply@test.local"])(
    "gives every attempt of a job the same Message-ID, from %s",
    async (from) => {
      vi.stubEnv("MAIL_FROM", from);
      const received = await plainSmtpServer();
      const mailer = await createSmtpMailer();

      await mailer.send(message, "job-1");
      await mailer.send(message, "job-1");

      expect(received.join("").match(/^Message-ID: .*$/gim)).toEqual([
        "Message-ID: <job-1@test.local>",
        "Message-ID: <job-1@test.local>",
      ]);
    },
  );

  it("ends a send that takes too long as a whole", async () => {
    await plainSmtpServer({ greeting: "" });
    const realTimeout = AbortSignal.timeout.bind(AbortSignal);
    const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => realTimeout(100));

    await expect((await createSmtpMailer()).send(message, "job-1")).rejects.toMatchObject({ code: "EABORT" });

    expect(timeout).toHaveBeenCalledWith(120_000);
  });
});
