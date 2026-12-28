import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type AddressInfo } from "node:net";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { pool } from "@/db/client";
import { QUEUES, getBoss, stopBoss } from "@/server/jobs/boss";
import { enqueueEmail } from "@/server/jobs/queue";

/** An SMTP server that takes 3 seconds to accept a message. */
function slowSmtpServer() {
  let onData: () => void;
  const receivingData = new Promise<void>((resolve) => (onData = resolve));
  const server = createServer((socket) => {
    let inData = false;
    let body = "";
    socket.on("error", () => {});
    socket.write("220 slow ready\r\n");
    socket.on("data", (chunk) => {
      const text = chunk.toString();
      if (inData) {
        body += text; // the end marker can arrive split across chunks
        if (!body.endsWith("\r\n.\r\n")) return;
        inData = false;
        onData();
        setTimeout(() => socket.write("250 accepted\r\n"), 3000);
      } else if (text.startsWith("DATA")) {
        inData = true;
        socket.write("354 go on\r\n");
      } else if (text.startsWith("QUIT")) {
        socket.end("221 bye\r\n");
      } else {
        socket.write("250 ok\r\n");
      }
    });
  });
  return { server, receivingData };
}

let smtp: ReturnType<typeof slowSmtpServer>;
let worker: ChildProcess | undefined;

afterEach(async () => {
  worker?.kill("SIGKILL");
  smtp.server.close();
  await (await getBoss()).deleteAllJobs(QUEUES.email);
});

afterAll(() => stopBoss());

describe("worker process", () => {
  // Ctrl+C pressed twice, or a second "docker stop", sends the same signal again.
  it.each([
    ["SIGTERM", "SIGINT"],
    ["SIGTERM", "SIGTERM"],
    ["SIGINT", "SIGINT"],
  ] as const)("finishes the email it is sending when told to stop by %s and then %s", async (first, second) => {
    smtp = slowSmtpServer();
    await new Promise<void>((resolve) => smtp.server.listen(0, "127.0.0.1", resolve));
    await enqueueEmail({ kind: "reset", to: "slow@x.com", subject: "Hi", text: "Hello", html: "<p>Hello</p>" });

    const child = spawn(process.execPath, ["--import", "tsx", "src/worker/index.ts"], {
      // These override .env, which the worker loads for anything not already set.
      env: {
        ...process.env,
        SMTP_HOST: "127.0.0.1",
        SMTP_PORT: String((smtp.server.address() as AddressInfo).port),
        SMTP_SECURE: "false",
        SMTP_USER: "",
        SMTP_PASSWORD: "",
      },
      stdio: "inherit",
    });
    worker = child;
    const exited = new Promise<number | null>((resolve) => child.on("exit", resolve));

    await smtp.receivingData;
    child.kill(first);
    await new Promise((r) => setTimeout(r, 500));
    child.kill(second);

    expect(await exited).toBe(0);
    const { rows } = await pool.query("select state from pgboss.job where name = $1 and data->>'to' = $2", [
      QUEUES.email,
      "slow@x.com",
    ]);
    expect(rows).toEqual([{ state: "completed" }]);
  });
});
