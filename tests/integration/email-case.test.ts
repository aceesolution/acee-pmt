import { describe, expect, it } from "vitest";
import { db } from "@/db/client";
import { invites, user } from "@/db/schema";

describe("email case", () => {
  it("rejects a user email that is not lowercase", async () => {
    await expect(db.insert(user).values({ name: "A", email: "A@test.local" })).rejects.toMatchObject({
      cause: { constraint: "users_email_lowercase" },
    });
  });

  it("rejects an invite email that is not lowercase", async () => {
    const [inviter] = await db.insert(user).values({ name: "A", email: "a@test.local" }).returning();

    await expect(
      db.insert(invites).values({
        email: "New@test.local",
        role: "front_desk",
        tokenHash: "hash",
        invitedBy: inviter.id,
        expiresAt: new Date(Date.now() + 60_000),
      }),
    ).rejects.toMatchObject({ cause: { constraint: "invites_email_lowercase" } });
  });
});
