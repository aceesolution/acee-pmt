import { afterAll, beforeEach } from "vitest";
import { closeDb } from "@/db/client";
import { resetEmailLimiters } from "@/server/auth/email-limits";
import { resetDb } from "./helpers/db";

beforeEach(async () => {
  await resetDb();
  resetEmailLimiters();
});

afterAll(async () => {
  await closeDb();
});
