import { describe, expect, it } from "vitest";
import type { Role } from "@/lib/roles";
import { ApiError } from "@/server/http/errors";
import { type Action, assertCan, assertCanOnTeam, can, canOnTeam } from "@/server/permissions/permissions";

const actor = (role: Role) => ({ id: "u1", role, teamId: null });

// Expected result for every role × action. Order: admin, team_lead, member, front_desk.
const matrix: Record<Action, [boolean, boolean, boolean, boolean]> = {
  "users.view": [true, true, true, true],
  "users.manage": [true, false, false, false],
  "invites.manage": [true, false, false, false],
  "teams.view": [true, true, true, true],
  "teams.manage": [true, false, false, false],
  "projects.view": [true, true, true, true],
  "projects.manage": [true, false, false, false],
  "boards.view": [true, true, true, true],
};
const order: Role[] = ["admin", "team_lead", "member", "front_desk"];

describe("can", () => {
  for (const [action, expected] of Object.entries(matrix) as [Action, boolean[]][]) {
    order.forEach((role, i) => {
      it(`${role} ${expected[i] ? "can" : "cannot"} ${action}`, () => {
        expect(can(actor(role), action)).toBe(expected[i]);
      });
    });
  }
});

describe("assertCan", () => {
  it("throws FORBIDDEN when not allowed", () => {
    expect(() => assertCan(actor("member"), "users.manage")).toThrow(ApiError);
  });

  it("does nothing when allowed", () => {
    expect(() => assertCan(actor("admin"), "users.manage")).not.toThrow();
  });
});

const OWN = "00000000-0000-4000-8000-000000000001";
const OTHER = "00000000-0000-4000-8000-000000000002";

describe("canOnTeam", () => {
  // Columns: own team, other team.
  it.each([
    ["admin", "boards.manage", true, true],
    ["admin", "lists.manage", true, true],
    ["admin", "cards.create", true, true],
    ["admin", "cards.edit", true, true],
    ["admin", "cards.archive", true, true],
    ["team_lead", "boards.manage", true, false],
    ["team_lead", "lists.manage", true, false],
    ["team_lead", "cards.create", true, false],
    ["team_lead", "cards.edit", true, false],
    ["team_lead", "cards.archive", true, false],
    ["member", "boards.manage", false, false],
    ["member", "lists.manage", false, false],
    ["member", "cards.create", true, false],
    ["member", "cards.edit", true, false],
    ["member", "cards.archive", false, false],
    ["front_desk", "boards.manage", false, false],
    ["front_desk", "lists.manage", false, false],
    ["front_desk", "cards.create", true, true],
    ["front_desk", "cards.edit", false, false],
    ["front_desk", "cards.archive", false, false],
  ] as const)("%s, %s", (role, action, own, other) => {
    const actor = { id: OWN, role, teamId: OWN };
    expect(canOnTeam(actor, action, OWN)).toBe(own);
    expect(canOnTeam(actor, action, OTHER)).toBe(other);
  });

  it("gives an admin without a team every board", () => {
    expect(canOnTeam({ id: OWN, role: "admin", teamId: null }, "cards.edit", OTHER)).toBe(true);
  });
});

describe("assertCanOnTeam", () => {
  const lead = { id: "u1", role: "team_lead", teamId: OWN } as const;

  it("throws FORBIDDEN when not allowed", () => {
    expect(() => assertCanOnTeam(lead, "boards.manage", OTHER)).toThrow(ApiError);
  });

  it("does nothing when allowed", () => {
    expect(() => assertCanOnTeam(lead, "boards.manage", OWN)).not.toThrow();
  });
});
