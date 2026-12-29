import { describe, expect, it } from "vitest";
import { roleLabels, roleRequiresTeam, roles } from "@/lib/roles";

describe("roles", () => {
  it("lists the four roles in order", () => {
    expect(roles).toEqual(["admin", "team_lead", "member", "front_desk"]);
  });

  it("has a label for every role", () => {
    for (const role of roles) expect(roleLabels[role]).toBeTruthy();
  });

  it("requires a team only for team leads and members", () => {
    expect(roleRequiresTeam("team_lead")).toBe(true);
    expect(roleRequiresTeam("member")).toBe(true);
    expect(roleRequiresTeam("admin")).toBe(false);
    expect(roleRequiresTeam("front_desk")).toBe(false);
  });
});
