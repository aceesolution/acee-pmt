import { afterAll, beforeEach } from "vitest";
import { closeDb } from "@/db/client";
import { resetDb } from "./helpers/db";

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await closeDb();
});
