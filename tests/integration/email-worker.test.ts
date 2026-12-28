import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { pool } from "@/db/client";
import type { EmailMessage } from "@/server/email/templates";
import { QUEUES, getBoss, stopBoss } from "@/server/jobs/boss";
import { startEmailWorker } from "@/server/jobs/email-worker";
import { enqueueEmail } from "@/server/jobs/queue";

// pg-boss tables are not reset between tests, and stopping the instance also stops its workers.
afterEach(async () => {
  vi.restoreAllMocks();
  await (await getBoss()).deleteAllJobs(QUEUES.email);
  await stopBoss();
});

afterAll(async () => {
  await stopBoss();
});

async function waitFor(check: () => boolean | Promise<boolean>, timeoutMs = 15_000) {
  const start = Date.now();
  while (!(await check())) {
    if (Date.now() - start > timeoutMs) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 200));
  }
}

const message = (kind: EmailMessage["kind"] = "reset"): EmailMessage => ({
  kind,
  to: "secret.person@x.com",
  subject: "Secret subject",
  text: "http://app/reset?token=secret-token",
  html: '<a href="http://app/reset?token=secret-token">Reset</a>',
});

async function storedJob() {
  const { rows } = await pool.query<{
    id: string;
    state: string;
    retry_limit: number;
    retry_delay: number;
    retry_backoff: boolean;
    retry_delay_max: number;
    retention: number;
    lifetime: number;
  }>(
    `select id, state, retry_limit, retry_delay, retry_backoff, retry_delay_max,
       extract(epoch from keep_until - start_after)::int as retention,
       round(extract(epoch from (data->>'expiresAt')::timestamptz - created_on))::int as lifetime
     from pgboss.job where name = $1`,
    [QUEUES.email],
  );
  return rows[0];
}

/** The shortest time from the first attempt to the last: pg-boss doubles the wait and adds up to as much again. */
function shortestRetrySeconds(job: { retry_limit: number; retry_delay: number; retry_delay_max: number }) {
  let total = 0;
  for (let n = 0; n < job.retry_limit; n++) total += Math.min(job.retry_delay_max, job.retry_delay * 2 ** n);
  return total;
}

describe("enqueueEmail", () => {
  it("retries an invite for at least as long as its link works", async () => {
    await enqueueEmail(message("invite"));

    const job = await storedJob();
    expect(shortestRetrySeconds(job)).toBeGreaterThanOrEqual(job.lifetime);
  });

  it.each([
    { kind: "reset", retryLimit: 12, retryDelayMax: 300, lifetime: 3600 },
    { kind: "invite", retryLimit: 174, retryDelayMax: 3600, lifetime: 604_800 },
  ] as const)("stores the delivery settings for a $kind email", async (expected) => {
    await enqueueEmail(message(expected.kind));

    const job = await storedJob();
    expect(job).toMatchObject({
      retry_limit: expected.retryLimit,
      retry_delay: 30,
      retry_backoff: true,
      retry_delay_max: expected.retryDelayMax,
      retention: expected.lifetime,
    });
    // expiresAt comes from this process's clock and created_on from the database's.
    expect(Math.abs(job.lifetime - expected.lifetime)).toBeLessThan(10);
  });
});

describe("email worker", () => {
  it("sends a queued email through the mailer", async () => {
    const sent: EmailMessage[] = [];
    await startEmailWorker(await getBoss(), { send: async (m) => void sent.push(m) });

    await enqueueEmail(message());

    await waitFor(() => sent.length === 1);
    expect(sent[0]).toEqual(message());
  });

  it("completes an expired job without sending it", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const send = vi.fn(async () => {});
    await enqueueEmail(message("invite"));
    const { id } = await storedJob();
    await pool.query(
      `update pgboss.job set data = jsonb_set(data, '{expiresAt}', to_jsonb('2000-01-01T00:00:00.000Z'::text))
       where id = $1`,
      [id],
    );

    await startEmailWorker(await getBoss(), { send });

    await waitFor(async () => (await storedJob()).state === "completed");
    expect(send).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith("email expired, not sent", { id, kind: "invite" });
  });

  it("leaves a failed job to be retried and logs nothing private", async () => {
    const logs = (["log", "info", "warn", "error"] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => {}),
    );
    // SMTP errors can quote the recipient and the message back.
    const failure = Object.assign(new Error("550 secret.person@x.com rejected ?token=secret-token"), {
      code: "EENVELOPE",
      responseCode: 421,
    });
    await enqueueEmail(message());
    const { id } = await storedJob();

    await startEmailWorker(await getBoss(), { send: () => Promise.reject(failure) });

    await waitFor(async () => (await storedJob()).state === "retry");
    const calls = logs.flatMap((spy) => spy.mock.calls);
    expect(calls).toEqual([
      ["email send failed", { id, kind: "reset", retryCount: 0, code: "EENVELOPE", responseCode: 421 }],
    ]);
  });
});
