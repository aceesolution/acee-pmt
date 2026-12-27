import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/db/client";
import { isUniqueViolation } from "@/db/errors";
import { invites, user } from "@/db/schema";

async function createInviter(): Promise<string> {
  const [row] = await db.insert(user).values({ name: "Admin", email: "admin@test.local" }).returning();
  return row.id;
}

function invite(invitedBy: string, tokenHash: string) {
  return db.insert(invites).values({
    email: "new@test.local",
    role: "front_desk",
    tokenHash,
    invitedBy,
    expiresAt: new Date(Date.now() + 60_000),
  });
}

describe("pending invites", () => {
  it("rejects a second pending invite for the same email", async () => {
    const inviter = await createInviter();
    await invite(inviter, "first");

    const error = await invite(inviter, "second").then(
      () => undefined,
      (err: unknown) => err,
    );

    expect(isUniqueViolation(error, "invites_pending_email_unique")).toBe(true);
    expect(isUniqueViolation(error, "invites_token_hash_unique")).toBe(false);
  });

  it("allows a new invite once the first is accepted", async () => {
    const inviter = await createInviter();
    await invite(inviter, "first");
    await db.update(invites).set({ acceptedAt: new Date() }).where(eq(invites.tokenHash, "first"));

    await invite(inviter, "second");

    expect(await db.select().from(invites)).toHaveLength(2);
  });
});
