import { sql } from "drizzle-orm";
import { inspect } from "node:util";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { POST as ACCEPT } from "@/app/api/v1/invites/accept/route";
import { POST } from "@/app/api/v1/invites/route";
import { db } from "@/db/client";
import { invites } from "@/db/schema";
import type { EmailMessage } from "@/server/email/templates";
import { acceptLimiter } from "@/server/invites/accept-limiter";
import { QUEUES, getBoss, stopBoss } from "@/server/jobs/boss";
import { call } from "./helpers/http";
import { loginAs } from "./helpers/users";

// The real queue. resetDb does not empty pg-boss's own tables, so each test uses its own address.

afterAll(async () => {
  // Left behind, these would be the first jobs a later test's worker picks up.
  await (await getBoss()).deleteAllJobs(QUEUES.email);
  await stopBoss();
});

afterEach(() => {
  vi.restoreAllMocks();
  acceptLimiter.reset();
});

async function queuedFor(email: string) {
  await getBoss();
  const { rows } = await db.execute<{ data: EmailMessage }>(
    sql`select data from pgboss.job where name = 'email' and data->>'to' = ${email}`,
  );
  return rows.map((r) => r.data);
}

const tokenIn = (message: EmailMessage) => message.text.match(/\/invite\/([A-Za-z0-9_-]+)/)![1];

async function invite(email: string) {
  const admin = await loginAs("admin");
  const send = () => call(POST, { method: "POST", headers: admin.headers, body: { email, role: "front_desk" } });
  return send;
}

/** Makes `trigger` raise inside the database while `run` is running. */
async function whileRaising(trigger: string, run: () => Promise<void>) {
  await db.execute(sql`create function test_reject_queue() returns trigger language plpgsql
    as $$ begin raise exception 'rejected by test'; end $$`);
  try {
    await db.execute(sql.raw(`create ${trigger} for each row execute function test_reject_queue()`));
    await run();
  } finally {
    await db.execute(sql`drop function test_reject_queue() cascade`);
  }
}

describe("queueing the invite email", () => {
  it("stores exactly one job for an invite", async () => {
    const email = "one-job@test.local";
    const send = await invite(email);

    expect((await send()).status).toBe(201);

    const jobs = await queuedFor(email);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ kind: "invite", to: email });
  });

  it("keeps the old invite and stores no new one when the job cannot be stored", async () => {
    const email = "no-job@test.local";
    const send = await invite(email);
    await send();
    const before = await db.select().from(invites);
    const [first] = await queuedFor(email);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    await whileRaising("trigger test_reject_queue before insert on pgboss.job", async () => {
      expect((await send()).status).toBe(500);
    });

    expect(await db.select().from(invites)).toEqual(before);
    expect(await queuedFor(email)).toHaveLength(1);
    // The failed insert carried the whole email, link included.
    const logged = inspect(error.mock.calls, { depth: 10 });
    expect(logged).toContain("rejected by test");
    expect(logged).not.toContain("/invite/");
    expect(logged).not.toContain(email);

    const accepted = await call(ACCEPT, {
      method: "POST",
      body: { token: tokenIn(first), name: "A", password: "a-strong-password" },
    });
    expect(accepted.status).toBe(201);
  });

  it("stores no job when the invite cannot be committed", async () => {
    const email = "no-commit@test.local";
    const send = await invite(email);
    await getBoss();
    vi.spyOn(console, "error").mockImplementation(() => {});

    // Deferred, so it raises at COMMIT, after the email has been queued.
    await whileRaising(
      "constraint trigger test_reject_queue after insert on invites deferrable initially deferred",
      async () => {
        expect((await send()).status).toBe(500);
      },
    );

    expect(await db.select().from(invites)).toEqual([]);
    expect(await queuedFor(email)).toEqual([]);
  });
});
