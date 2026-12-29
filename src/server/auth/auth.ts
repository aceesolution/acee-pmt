import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { bearer } from "better-auth/plugins/bearer";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import * as schema from "@/db/schema";
import { env } from "@/lib/env";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "@/lib/password-policy";
import { resetPasswordEmail } from "@/server/email/templates";
import { ApiError } from "@/server/http/errors";
import { errorSummary, withoutErrorValues } from "@/server/jobs/error-summary";
import { enqueueEmail } from "@/server/jobs/queue";
import { checkEmailLimit, type EmailLimit, passwordWasReset, signInSucceeded } from "./email-limits";

// Every Better Auth endpoint the web and mobile apps have no use for. Profile edits go through
// PATCH /api/v1/me, which validates them. `auth.api.*` calls on the server are not affected.
const DISABLED_PATHS = [
  "/account-info",
  "/change-email",
  "/change-password",
  "/delete-user",
  "/delete-user/callback",
  "/error",
  "/get-access-token",
  "/link-social",
  "/list-accounts",
  "/list-sessions",
  "/ok",
  "/refresh-token",
  "/revoke-other-sessions",
  "/revoke-session",
  "/revoke-sessions",
  "/send-verification-email",
  "/sign-in/social",
  "/sign-up/email",
  "/unlink-account",
  "/update-session",
  "/update-user",
  "/verify-email",
  "/verify-password",
];

const EMAIL_LIMITED_PATHS: Record<string, EmailLimit> = {
  "/sign-in/email": "signIn",
  "/request-password-reset": "reset",
};

/** The same answer for every address, so it says nothing about which ones have an account. */
function limitEmail(kind: EmailLimit, email: string, headers: Headers): void {
  try {
    checkEmailLimit(kind, email, headers);
  } catch (err) {
    if (!(err instanceof ApiError)) throw err;
    throw new APIError("TOO_MANY_REQUESTS", { message: "Too many requests. Please try again later." });
  }
}

function createAuth() {
  const e = env();
  return betterAuth({
    appName: "Team Board",
    baseURL: e.APP_URL,
    secret: e.BETTER_AUTH_SECRET,
    trustedOrigins: [e.APP_URL],
    database: drizzleAdapter(db, {
      provider: "pg",
      // Off by default. A password reset that fails halfway must not end the sessions or use up the link.
      transaction: true,
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
      },
    }),
    advanced: {
      database: { generateId: "uuid" },
      // Set explicitly: Better Auth turns the origin check off by itself under NODE_ENV=test.
      disableOriginCheck: false,
      // The reply must not wait for the email, or its timing would show which addresses exist.
      backgroundTasks: { handler: (promise) => void promise },
    },
    disabledPaths: DISABLED_PATHS,
    // Better Auth and its router print errors whole, and a database error holds its query values:
    // password hashes, session tokens, addresses. So errors it cannot answer are thrown out to the
    // route, and everything it logs itself loses them here.
    onAPIError: { throw: true },
    logger: {
      log: (level, ...args) => console[level]("[Better Auth]", ...args.map((arg) => withoutErrorValues(arg))),
    },
    // Reset tokens are stored hashed, so a leaked database cannot be used to reset passwords.
    verification: { storeIdentifier: "hashed" },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true, // accounts are only created through invites
      minPasswordLength: MIN_PASSWORD_LENGTH,
      maxPasswordLength: MAX_PASSWORD_LENGTH,
      resetPasswordTokenExpiresIn: 60 * 60,
      revokeSessionsOnPasswordReset: true,
      // The new password is already saved here, so nothing in this hook may turn the answer into an error.
      onPasswordReset: async ({ user }, request) => {
        passwordWasReset(user.email, request?.headers ?? new Headers());
        try {
          // The user's other reset links, which someone else may have asked for or found.
          await db.delete(schema.verification).where(eq(schema.verification.value, user.id));
        } catch (err) {
          console.error("other reset links could not be removed", errorSummary(err));
        }
      },
      sendResetPassword: async ({ user, url }) => {
        try {
          await enqueueEmail(resetPasswordEmail({ to: user.email, name: user.name, url }));
        } catch (err) {
          // Only the summary: the whole error can carry the address and the reset link.
          console.error("password reset email could not be queued", errorSummary(err));
        }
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
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        // The OAuth callback has a parameter in its path, which `disabledPaths` cannot match.
        if (ctx.path === "/callback/:id") throw new APIError("NOT_FOUND");
        const kind = EMAIL_LIMITED_PATHS[ctx.path];
        // This runs before the body is validated.
        const email: unknown = ctx.body?.email;
        if (kind && typeof email === "string") limitEmail(kind, email, ctx.headers ?? new Headers());
      }),
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path === "/sign-in/email" && ctx.context.newSession) {
          signInSucceeded(ctx.body.email, ctx.headers ?? new Headers());
        }
      }),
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
        // Generous, because the whole office shares one address. See email-limits.ts for accounts.
        "/sign-in/email": { window: 60, max: 30 },
        "/request-password-reset": { window: 300, max: 10 },
        "/get-session": { window: 60, max: 1000 },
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
