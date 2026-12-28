import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { type DbExecutor, db } from "@/db/client";
import { isUniqueViolation } from "@/db/errors";
import { invites, user } from "@/db/schema";
import { env } from "@/lib/env";
import type { Role } from "@/lib/roles";
import { assertStillActiveAdmin } from "@/server/auth/active-admin";
import type { SessionUser } from "@/server/auth/session";
import { inviteEmail } from "@/server/email/templates";
import { ApiError } from "@/server/http/errors";
import { enqueueEmail } from "@/server/jobs/queue";
import type { Actor } from "@/server/permissions/permissions";
import { assertTeamExists } from "@/server/teams/service";
import { createUserWithPassword } from "@/server/users/credentials";
import { INVITE_TTL_MS, generateInviteToken, hashInviteToken } from "./token";

type InviteRow = typeof invites.$inferSelect;

function toInviteDto(row: InviteRow, now = new Date()) {
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    teamId: row.teamId,
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
    expired: row.expiresAt <= now,
  };
}

const emailTaken = () => new ApiError("CONFLICT", "A user with this email already exists");

async function emailHasAccount(email: string, executor: DbExecutor = db): Promise<boolean> {
  const [row] = await executor.select({ id: user.id }).from(user).where(eq(user.email, email));
  return Boolean(row);
}

export async function createInvite(
  actor: SessionUser,
  input: { email: string; role: Role; teamId: string | null },
) {
  const email = input.email.toLowerCase();
  if (await emailHasAccount(email)) throw emailTaken();
  if (input.teamId) await assertTeamExists(input.teamId);

  const token = generateInviteToken();
  const row = await db.transaction(async (tx) => {
    await assertStillActiveAdmin(tx, actor.id);
    // Only one pending invite per email: a new invite replaces the old one and its link.
    await tx.delete(invites).where(and(eq(invites.email, email), isNull(invites.acceptedAt)));
    // Again, now: the delete waited for any accept of the old invite, which creates the account.
    if (await emailHasAccount(email, tx)) throw emailTaken();
    const [inserted] = await tx
      .insert(invites)
      .values({
        email,
        role: input.role,
        teamId: input.teamId,
        tokenHash: hashInviteToken(token),
        expiresAt: new Date(Date.now() + INVITE_TTL_MS),
        invitedBy: actor.id,
      })
      .returning();
    // In the same transaction: a failure here leaves the old invite, and its link, in place.
    const url = `${env().APP_URL}/invite/${token}`;
    await enqueueEmail(inviteEmail({ to: email, inviterName: actor.name, url }), tx);
    return inserted;
  }).catch((err: unknown) => {
    // Two invites for the same email at the same moment: the database lets only one through.
    if (isUniqueViolation(err, "invites_pending_email_unique")) {
      throw new ApiError("CONFLICT", "This email was just invited by someone else");
    }
    throw err;
  });

  return toInviteDto(row);
}

export async function listPendingInvites() {
  const rows = await db.select().from(invites).where(isNull(invites.acceptedAt)).orderBy(desc(invites.createdAt));
  const now = new Date();
  return rows.map((r) => toInviteDto(r, now));
}

export async function revokeInvite(actor: Actor, id: string): Promise<void> {
  const deleted = await db.transaction(async (tx) => {
    await assertStillActiveAdmin(tx, actor.id);
    return tx
      .delete(invites)
      .where(and(eq(invites.id, id), isNull(invites.acceptedAt)))
      .returning({ id: invites.id });
  });
  if (deleted.length === 0) throw new ApiError("NOT_FOUND", "Invite not found");
}

export async function acceptInvite(input: { token: string; name: string; password: string }) {
  const tokenHash = hashInviteToken(input.token);
  const accepted = db.transaction(async (tx) => {
    // Claim the invite atomically: a second, concurrent accept finds nothing to update.
    const [invite] = await tx
      .update(invites)
      .set({ acceptedAt: new Date() })
      .where(and(eq(invites.tokenHash, tokenHash), isNull(invites.acceptedAt), gt(invites.expiresAt, new Date())))
      .returning();
    if (!invite) throw new ApiError("NOT_FOUND", "This invite link is invalid or has expired");

    const [existing] = await tx.select({ id: user.id }).from(user).where(eq(user.email, invite.email));
    if (existing) throw emailTaken();

    const created = await createUserWithPassword(tx, {
      email: invite.email,
      name: input.name,
      role: invite.role,
      teamId: invite.teamId,
      password: input.password,
    });
    return { id: created.id, email: created.email, name: created.name };
  });
  return accepted.catch((err: unknown) => {
    // The account was created between the lookup above and the insert.
    if (isUniqueViolation(err, "users_email_unique")) {
      throw emailTaken();
    }
    throw err;
  });
}
