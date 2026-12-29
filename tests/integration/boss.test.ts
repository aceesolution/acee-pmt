import { PgBoss } from "pg-boss";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { pool } from "@/db/client";
import { SEND_TIMEOUT_MS } from "@/server/email/mailer";
import { QUEUES, getBoss, stopBoss } from "@/server/jobs/boss";
import { enqueueEmail } from "@/server/jobs/queue";

afterEach(async () => {
  vi.restoreAllMocks();
  await stopBoss();
});

afterAll(async () => {
  // pg-boss tables are not reset between tests, so a worker in another file would pick these up.
  await (await getBoss()).deleteAllJobs(QUEUES.email);
  await stopBoss();
});

const message = (to: string) => ({ kind: "reset" as const, to, subject: "Hi", text: "Hello", html: "<p>Hello</p>" });

async function jobFor(to: string) {
  const { rows } = await pool.query<{ id: string; state: string; deletion_seconds: number; expire_seconds: number }>(
    "select id, state, deletion_seconds, expire_seconds from pgboss.job where name = $1 and data->>'to' = $2",
    [QUEUES.email, to],
  );
  return rows[0];
}

describe("getBoss", () => {
  it("tries again after a failed start", async () => {
    vi.spyOn(PgBoss.prototype, "start").mockRejectedValueOnce(new Error("database is down"));
    const stop = vi.spyOn(PgBoss.prototype, "stop");

    await expect(getBoss()).rejects.toThrow("database is down");
    expect(stop).toHaveBeenCalledTimes(1);

    const boss = await getBoss();
    expect(await boss.getQueue(QUEUES.email)).not.toBeNull();
  });

  it("stops the started instance when setting up the queues fails", async () => {
    vi.spyOn(PgBoss.prototype, "createQueue").mockRejectedValueOnce(new Error("no queue"));
    const stop = vi.spyOn(PgBoss.prototype, "stop");

    await expect(getBoss()).rejects.toThrow("no queue");
    expect(stop).toHaveBeenCalledTimes(1);
    await expect(getBoss()).resolves.toBeInstanceOf(PgBoss);
  });

  it("starts one instance for simultaneous calls", async () => {
    const start = vi.spyOn(PgBoss.prototype, "start");

    const [first, second] = await Promise.all([getBoss(), getBoss()]);
    expect(second).toBe(first);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it("lets stopBoss run while a start is failing", async () => {
    vi.spyOn(PgBoss.prototype, "start").mockRejectedValueOnce(new Error("database is down"));

    const first = expect(getBoss()).rejects.toThrow("database is down");
    await expect(stopBoss()).resolves.toBeUndefined();
    await first;
  });
});

describe("dev reloads", () => {
  it("reuses the started instance when the module is loaded again", async () => {
    const boss = await getBoss();
    vi.resetModules();
    const reloaded = await import("@/server/jobs/boss");

    expect(reloaded.getBoss).not.toBe(getBoss);
    expect(await reloaded.getBoss()).toBe(boss);
  });
});

describe("pg-boss error logging", () => {
  const failure = (message: string) => Object.assign(new Error(message), { code: "57P01", detail: "private" });

  it("logs only the message, code and stack of an error event", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    (await getBoss()).emit("error", failure("connection lost"));

    expect(error.mock.calls).toEqual([["pg-boss error", { message: "connection lost", code: "57P01", stack: expect.any(String) }]]);
  });

  it("logs only the message, code and stack when the cleanup stop fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(PgBoss.prototype, "createQueue").mockRejectedValueOnce(new Error("no queue"));
    const stop = vi.spyOn(PgBoss.prototype, "stop").mockRejectedValueOnce(failure("cannot stop"));

    await expect(getBoss()).rejects.toThrow("no queue");

    expect(error.mock.calls).toEqual([["pg-boss stop failed", { message: "cannot stop", code: "57P01", stack: expect.any(String) }]]);
    await (stop.mock.contexts[0] as PgBoss).stop(); // the mocked call left it running
  });
});

describe("email job expiry", () => {
  it("gives an existing queue a limit just above the longest send", async () => {
    await (await getBoss()).updateQueue(QUEUES.email, { expireInSeconds: 900 });
    await stopBoss();

    await enqueueEmail(message("expiry@x.com"));

    const { expire_seconds } = await jobFor("expiry@x.com");
    expect(expire_seconds * 1000).toBeGreaterThan(SEND_TIMEOUT_MS);
    expect(expire_seconds).toBe(150);
  });
});

describe("email job retention", () => {
  it("applies the 1 hour limit to a queue that already exists", async () => {
    await (await getBoss()).updateQueue(QUEUES.email, { deleteAfterSeconds: 604_800 });
    await stopBoss();

    await enqueueEmail(message("existing@x.com"));

    expect((await jobFor("existing@x.com")).deletion_seconds).toBe(3600);
  });

  // Runs pg-boss's own cleanup, so it also covers how often that cleanup is allowed to run.
  it.each(["completed", "failed"] as const)("deletes a %s job after 1 hour", async (state) => {
    const to = `${state}@x.com`;
    const boss = await getBoss();
    await enqueueEmail(message(to));
    const { id } = await jobFor(to);
    // No retries left, so that fail() is permanent.
    await pool.query("update pgboss.job set retry_limit = 0 where id = $1", [id]);
    await boss.fetch(QUEUES.email, { batchSize: 100 });
    if (state === "completed") await boss.complete(QUEUES.email, id);
    else await boss.fail(QUEUES.email, id);
    expect((await jobFor(to)).state).toBe(state);

    await pool.query("update pgboss.job set completed_on = now() - interval '61 minutes' where id = $1", [id]);
    await pool.query("update pgboss.queue set maintain_on = now() - interval '5 minutes' where name = $1", [
      QUEUES.email,
    ]);
    await boss.supervise(QUEUES.email);

    expect(await jobFor(to)).toBeUndefined();
  });
});
