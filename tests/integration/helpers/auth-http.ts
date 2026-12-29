import { eq } from "drizzle-orm";
import { expect, vi } from "vitest";
import { POST } from "@/app/api/auth/[...all]/route";
import { db } from "@/db/client";
import { user } from "@/db/schema";
import { getAuth } from "@/server/auth/auth";
import type { EmailMessage } from "@/server/email/templates";
import { enqueueEmail } from "@/server/jobs/queue";
import { call } from "./http";

/** Sends a request through the public route, the way a browser or app would. */
export function authPost(path: string, body: unknown, headers: Record<string, string> = {}) {
  return call(POST, {
    method: "POST",
    path: `/api/auth${path}`,
    headers: { origin: "http://localhost:3000", ...headers },
    body,
  });
}

/** The token in the most recently queued email. The test file must mock the queue module. */
export function lastResetToken(): string {
  const message = vi.mocked(enqueueEmail).mock.calls.at(-1)?.[0] as EmailMessage;
  const token = message.text.match(/reset-password\/([^?\s]+)/)?.[1];
  expect(token).toBeTruthy();
  return token!;
}

/** Asks for a reset for `email` and returns the token from the queued email. */
export async function requestResetToken(email: string) {
  await getAuth().api.requestPasswordReset({ body: { email, redirectTo: "/reset-password" } });
  return lastResetToken();
}

export async function readUser(id: string) {
  const [row] = await db.select().from(user).where(eq(user.id, id));
  return row;
}
