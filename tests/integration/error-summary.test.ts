import { sql } from "drizzle-orm";
import { inspect } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import { db } from "@/db/client";
import { createInvite } from "@/server/invites/service";
import { errorSummary } from "@/server/jobs/error-summary";
import { createUser } from "./helpers/users";

vi.mock("@/server/jobs/queue", () => ({ enqueueEmail: vi.fn() }));

afterEach(async () => {
  await db.execute(sql`drop function if exists test_reject_summary() cascade`);
});

describe("errorSummary of a failed query", () => {
  it("keeps a stack that shows the calling line and no query values", async () => {
    const admin = await createUser({ role: "admin" });
    await db.execute(sql`create function test_reject_summary() returns trigger language plpgsql
      as $$ begin raise exception 'rejected by test'; end $$`);
    await db.execute(sql`create trigger test_reject_summary before insert on invites
      for each row execute function test_reject_summary()`);

    const input = { email: "stack.check@test.local", role: "front_desk" as const, teamId: null };
    const failed = await createInvite(admin, input).then(
      () => undefined,
      (err: unknown) => err,
    );
    const summary = errorSummary(failed);

    expect(summary.stack).toContain("rejected by test");
    expect(summary.stack).toContain("src/server/invites/service.ts");
    const text = inspect(summary);
    expect(text).not.toContain(input.email);
    expect(text).not.toContain("params:");
    expect(text).not.toMatch(/[0-9a-f]{64}/);
  });
});
