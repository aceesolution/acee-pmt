import { describe, expect, it } from "vitest";
import type { Role } from "@/lib/roles";
import { ApiError } from "@/server/http/errors";
import { type Action, assertCan, can } from "@/server/permissions/permissions";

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
