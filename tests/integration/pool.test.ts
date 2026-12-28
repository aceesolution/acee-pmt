import { describe, expect, it, vi } from "vitest";
import { POST as acceptInvite } from "@/app/api/v1/invites/accept/route";
import { pool } from "@/db/client";
import { getAuth } from "@/server/auth/auth";
import { getSessionUser } from "@/server/auth/session";
import type { EmailMessage } from "@/server/email/templates";
import { createInvite } from "@/server/invites/service";
import { enqueueEmail } from "@/server/jobs/queue";
import { authPost, requestResetToken } from "./helpers/auth-http";
import { call } from "./helpers/http";
import { createUser, loginAs } from "./helpers/users";

vi.mock("@/server/jobs/queue", () => ({ enqueueEmail: vi.fn() }));

// A request that waits for a second connection while it holds one can only get stuck when there are
// more of them than connections. The pool then gives up after 5 seconds, which shows here as a 500.
const REQUESTS = pool.options.max * 2 + 5;
const each = <T>(run: (i: number) => Promise<T>) => Promise.all(Array.from({ length: REQUESTS }, (_, i) => run(i)));
const allGive = (status: number) => Array(REQUESTS).fill(status);

describe("more simultaneous requests than database connections", () => {
  it("signs everyone in", async () => {
    const users = await each(() => createUser());
    // Checking real passwords takes so long that only a few sign-ins would reach the database at once.
    const { password } = await getAuth().$context;
    const verify = vi.spyOn(password, "verify").mockResolvedValue(true);
    const results = await each((i) => authPost("/sign-in/email", { email: users[i].email, password: users[i].password }));
    expect(verify).toHaveBeenCalledTimes(REQUESTS);
    verify.mockRestore();
    expect(results.map((r) => r.status)).toEqual(allGive(200));
  });

  it("resets every password", async () => {
    const users = await each(() => createUser());
    const tokens: string[] = [];
    for (const u of users) tokens.push(await requestResetToken(u.email));
    const results = await each((i) => authPost("/reset-password", { token: tokens[i], newPassword: "a-brand-new-password" }));
    expect(results.map((r) => r.status)).toEqual(allGive(200));
  });

  it("accepts every invite", async () => {
    const { headers } = await loginAs("admin");
    const admin = (await getSessionUser(new Headers(headers)))!;
    const tokens: string[] = [];
    for (let i = 0; i < REQUESTS; i++) {
      await createInvite(admin, { email: `new${i}@x.com`, role: "admin", teamId: null });
      const message = vi.mocked(enqueueEmail).mock.lastCall![0] as EmailMessage;
      tokens.push(message.text.match(/invite\/([\w-]+)/)![1]);
    }
    const results = await each((i) =>
      call(acceptInvite, { method: "POST", body: { token: tokens[i], name: "New", password: "a-long-password" } }),
    );
    expect(results.map((r) => r.status)).toEqual(allGive(201));
  }, 30_000);
});
