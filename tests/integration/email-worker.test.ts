import { afterAll, describe, expect, it } from "vitest";
import type { EmailMessage } from "@/server/email/templates";
import { getBoss, stopBoss } from "@/server/jobs/boss";
import { startEmailWorker } from "@/server/jobs/email-worker";
import { enqueueEmail } from "@/server/jobs/queue";

afterAll(async () => {
  await stopBoss();
});

async function waitFor(check: () => boolean, timeoutMs = 15_000) {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 200));
  }
}

describe("email worker", () => {
  it("sends a queued email through the mailer", async () => {
    const sent: EmailMessage[] = [];
    await startEmailWorker(await getBoss(), { send: async (m) => void sent.push(m) });

    await enqueueEmail({ to: "a@x.com", subject: "Hi", text: "Hello", html: "<p>Hello</p>" });

    await waitFor(() => sent.length === 1);
    expect(sent[0]).toEqual({ to: "a@x.com", subject: "Hi", text: "Hello", html: "<p>Hello</p>" });
  });
});
