import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { bearer } from "better-auth/plugins/bearer";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import * as schema from "@/db/schema";
import { env } from "@/lib/env";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "@/lib/password-policy";
import { resetPasswordEmail } from "@/server/email/templates";
import { enqueueEmail } from "@/server/jobs/queue";

function createAuth() {
  const e = env();
  return betterAuth({
    appName: "Team Board",
    baseURL: e.APP_URL,
    secret: e.BETTER_AUTH_SECRET,
    trustedOrigins: [e.APP_URL],
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
      },
    }),
    advanced: { database: { generateId: "uuid" } },
    // Reset tokens are stored hashed, so a leaked database cannot be used to reset passwords.
    verification: { storeIdentifier: "hashed" },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true, // accounts are only created through invites
      minPasswordLength: MIN_PASSWORD_LENGTH,
      maxPasswordLength: MAX_PASSWORD_LENGTH,
      resetPasswordTokenExpiresIn: 60 * 60,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        await enqueueEmail(resetPasswordEmail({ to: user.email, name: user.name, url }));
      },
    },
    user: {
      additionalFields: {
        role: { type: "string", required: true, input: false, defaultValue: "member" },
        teamId: { type: "string", required: false, input: false },
        active: { type: "boolean", required: true, input: false, defaultValue: true },
        timeZone: { type: "string", required: false, input: false },
      },
    },
    databaseHooks: {
      session: {
        create: {
          // Deactivated users cannot start new sessions.
          before: async (session) => {
            const [row] = await db
              .select({ active: schema.user.active })
              .from(schema.user)
              .where(eq(schema.user.id, session.userId));
            return row?.active ? undefined : false;
          },
        },
      },
    },
    rateLimit: {
      enabled: process.env.NODE_ENV !== "test",
      storage: "memory",
      window: 60,
      max: 100,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/request-password-reset": { window: 300, max: 3 },
      },
    },
    // Signed, so that a session token read from the database cannot be used on its own.
    plugins: [bearer({ requireSignature: true })],
  });
}

let instance: ReturnType<typeof createAuth> | undefined;

/** Created on first use so `next build` does not need secrets. */
export function getAuth() {
  instance ??= createAuth();
  return instance;
}
