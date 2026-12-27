import { describe, expect, it, vi } from "vitest";
import { db } from "@/db/client";
import { account, user } from "@/db/schema";
import { createUserWithPassword } from "@/server/users/credentials";

vi.mock("better-auth/crypto", () => ({ hashPassword: vi.fn(async (p: string) => `hashed:${p.length}`) }));
const { hashPassword } = await import("better-auth/crypto");

const create = (password: string) =>
  createUserWithPassword(db, {
    email: "new@test.local",
    name: "New",
    role: "member",
    teamId: null,
    password,
  });

describe("createUserWithPassword", () => {
  it.each([9, 129])("refuses a password of %i characters and creates nothing", async (length) => {
    await expect(create("x".repeat(length))).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    expect(await db.select().from(user)).toHaveLength(0);
    expect(await db.select().from(account)).toHaveLength(0);
  });

  it.each([10, 128])("accepts a password of %i characters", async (length) => {
    await expect(create("x".repeat(length))).resolves.toMatchObject({ email: "new@test.local" });
  });

  it("leaves no user behind when hashing fails", async () => {
    vi.mocked(hashPassword).mockRejectedValueOnce(new Error("out of memory"));
    await expect(create("x".repeat(10))).rejects.toThrow("out of memory");
    expect(await db.select().from(user)).toHaveLength(0);
  });
});
