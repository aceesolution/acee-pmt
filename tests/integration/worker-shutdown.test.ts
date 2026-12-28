import { spawn, type ChildProcess } from "node:child_process";
import { connect, createServer, type AddressInfo, type Server, type Socket } from "node:net";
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

/** Stands in front of the database and holds every connection until `release` says what to do with it. */
function heldDatabase() {
  let onConnection: () => void;
  const connected = new Promise<void>((resolve) => (onConnection = resolve));
  let release: (answer: "connect" | "refuse") => void = () => {};
  const released = new Promise<"connect" | "refuse">((resolve) => (release = resolve));
  const target = new URL(process.env.DATABASE_URL!);
  const server = createServer({ pauseOnConnect: true }, async (socket: Socket) => {
    socket.on("error", () => {});
    onConnection();
    if ((await released) === "refuse") return socket.destroy();
    const upstream = connect(Number(target.port), target.hostname);
    upstream.on("error", () => socket.destroy());
    socket.pipe(upstream).pipe(socket);
  });
  return { server, connected, release };
}

const listen = (server: Server) => new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const portOf = (server: Server) => String((server.address() as AddressInfo).port);

/** Runs the real worker. These settings override .env, which it loads for anything not already set. */
function startWorker(settings: Record<string, string>) {
  const child = spawn(process.execPath, ["--import", "tsx", "src/worker/index.ts"], {
    env: {
      ...process.env,
      SMTP_HOST: "127.0.0.1",
      SMTP_SECURE: "false",
      SMTP_USER: "",
      SMTP_PASSWORD: "",
      ...settings,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  worker = child;
  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk));
  child.stderr.on("data", (chunk) => (output += chunk));
  const exited = new Promise<number | null>((resolve) => child.on("close", resolve));
  return { child, exited, output: () => output };
}

async function jobStates(to: string) {
  const { rows } = await pool.query<{ state: string }>(
    "select state from pgboss.job where name = $1 and data->>'to' = $2",
    [QUEUES.email, to],
  );
  return rows.map((row) => row.state);
}

let server: Server | undefined;
let worker: ChildProcess | undefined;

afterEach(async () => {
  worker?.kill("SIGKILL");
  server?.close();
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
    const smtp = slowSmtpServer();
    server = smtp.server;
    await listen(server);
    await enqueueEmail({ kind: "reset", to: "slow@x.com", subject: "Hi", text: "Hello", html: "<p>Hello</p>" });

    const { child, exited } = startWorker({ SMTP_PORT: portOf(server) });
    await smtp.receivingData;
    child.kill(first);
    await new Promise((r) => setTimeout(r, 500));
    child.kill(second);

    expect(await exited).toBe(0);
    expect(await jobStates("slow@x.com")).toEqual(["completed"]);
  });

  it.each([
    ["SIGTERM", "connect"],
    ["SIGINT", "connect"],
    ["SIGTERM", "refuse"],
  ] as const)("stops cleanly on %s while it is starting, when the database then answers with %s", async (signal, answer) => {
    const database = heldDatabase();
    server = database.server;
    await listen(server);
    await enqueueEmail({ kind: "reset", to: "early@x.com", subject: "Hi", text: "Hello", html: "<p>Hello</p>" });
    const url = new URL(process.env.DATABASE_URL!);
    url.host = `127.0.0.1:${portOf(server)}`;

    const { child, exited, output } = startWorker({ DATABASE_URL: url.href, SMTP_PORT: "1" });
    await database.connected;
    child.kill(signal);
    await new Promise((r) => setTimeout(r, 500));
    database.release(answer);

    expect(await exited).toBe(0);
    expect(output()).toContain("worker stopping");
    expect(output()).not.toMatch(/worker ready|worker failed to start/);
    expect(await jobStates("early@x.com")).toEqual(["created"]);
  });
});
