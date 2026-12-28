import "dotenv/config";
import { Writable } from "node:stream";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { eq } from "drizzle-orm";
import { closeDb, db } from "@/db/client";
import { isUniqueViolation } from "@/db/errors";
import { user } from "@/db/schema";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "@/lib/password-policy";
import { singleLineName } from "@/lib/single-line-name";
import { z } from "@/server/http/zod";
import { errorSummary } from "@/server/jobs/error-summary";
import { createUserWithPassword } from "@/server/users/credentials";

/** Asks on the terminal without showing what is typed. Ctrl+C ends the script. */
async function askHidden(prompt: string): Promise<string> {
  process.stdout.write(prompt);
  // readline puts the terminal in raw mode, so it alone would echo, and its output goes nowhere.
  const nowhere = new Writable({ write: (_chunk, _encoding, done) => done() });
  const rl = createInterface({ input: process.stdin, output: nowhere, terminal: true });
  rl.on("SIGINT", () => {
    rl.close();
    process.stdout.write("\n");
    process.exit(130);
  });
  try {
    return await rl.question("");
  } finally {
    rl.close();
    process.stdout.write("\n");
  }
}

/** The options given, or none if the arguments cannot be parsed. */
function readOptions() {
  try {
    return parseArgs({ options: { email: { type: "string" }, name: { type: "string" } } }).values;
  } catch {
    // The error is dropped: its message repeats what was typed, which could be a password.
    return {};
  }
}

async function main() {
  const values: { email?: string; name?: string } = readOptions();
  if (!values.email || !values.name) {
    console.error('Usage: pnpm create-admin --email you@company.com --name "Your Name"');
    process.exit(1);
  }

  // The invite API's rule. Better Auth checks the same format at sign-in: an address it refuses could
  // never log in.
  const email = values.email.trim().toLowerCase();
  if (!z.email().max(254).safeParse(email).success) {
    console.error(`${email} is not a valid email address.`);
    process.exit(1);
  }

  // The same rule the API applies to a user's name.
  const parsedName = singleLineName(80).safeParse(values.name);
  if (!parsedName.success) {
    console.error(parsedName.error.issues[0].message);
    process.exit(1);
  }
  const name = parsedName.data;

  let password = process.env.ADMIN_PASSWORD;
  if (!password) {
    if (!process.stdin.isTTY) {
      console.error("Set ADMIN_PASSWORD, or run this in a terminal to type the password.");
      process.exit(1);
    }
    password = await askHidden(`Password (min ${MIN_PASSWORD_LENGTH} characters): `);
  }
  if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    console.error(`Password must be ${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters.`);
    process.exit(1);
  }

  const created = await db
    .transaction(async (tx) => {
      const [existing] = await tx.select({ id: user.id }).from(user).where(eq(user.email, email));
      if (existing) return null;
      return createUserWithPassword(tx, { email, name, role: "admin", teamId: null, password });
    })
    .catch((err) => {
      // Someone else added the address after the lookup.
      if (isUniqueViolation(err, "users_email_unique")) return null;
      throw err;
    });
  if (!created) {
    console.error(`A user with ${email} already exists.`);
    process.exitCode = 1;
    return;
  }
  console.log(`Created admin ${created.email} (${created.id}).`);
}

main()
  .catch((err) => {
    // Never the whole error: a failed insert carries the password hash in its query values.
    console.error("create-admin failed", errorSummary(err));
    process.exitCode = 1;
  })
  .finally(() => closeDb());
