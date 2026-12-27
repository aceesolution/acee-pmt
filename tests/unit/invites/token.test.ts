import { describe, expect, it } from "vitest";
import { generateInviteToken, hashInviteToken } from "@/server/invites/token";

describe("invite tokens", () => {
  it("generates long, URL-safe, unique tokens", () => {
    const a = generateInviteToken();
    const b = generateInviteToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
  });

  it("hashes deterministically to hex SHA-256, never returning the token", () => {
    const token = generateInviteToken();
    const hash = hashInviteToken(token);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hashInviteToken(token)).toBe(hash);
    expect(hash).not.toContain(token);
  });
});
