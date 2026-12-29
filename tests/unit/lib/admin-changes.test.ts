import { describe, expect, it } from "vitest";
import { assigneeOptions, formatDateTime, projectChanges, userChanges, userConfirmation } from "@/lib/admin-changes";

describe("userChanges", () => {
  const frontDesk = { role: "front_desk", teamId: null } as const;
  const member = { role: "member", teamId: "t1" } as const;

  it("sends role and team together when a front desk user with no team becomes a member", () => {
    expect(userChanges(frontDesk, { role: "member", teamId: "t1" })).toEqual({ role: "member", teamId: "t1" });
  });

  it("sends only the changed field", () => {
    expect(userChanges(member, { role: "team_lead", teamId: "t1" })).toEqual({ role: "team_lead" });
    expect(userChanges(member, { role: "member", teamId: "t2" })).toEqual({ teamId: "t2" });
  });

  it("sends a cleared team as null", () => {
    expect(userChanges(member, { role: "front_desk", teamId: "" })).toEqual({ role: "front_desk", teamId: null });
  });

  it("is null when nothing changed", () => {
    expect(userChanges(member, { role: "member", teamId: "t1" })).toBeNull();
    expect(userChanges(frontDesk, { role: "front_desk", teamId: "" })).toBeNull();
  });
});

describe("userConfirmation", () => {
  const member = { name: "Sita", role: "member", active: true } as const;
  const admin = { name: "Ram", role: "admin", active: true } as const;

  it("asks before deactivating, and says they are logged out everywhere", () => {
    const confirmation = userConfirmation(member, { active: false });
    expect(confirmation?.title).toBe("Deactivate Sita?");
    expect(confirmation?.body).toContain("logged out everywhere");
    expect(confirmation?.body).not.toContain("invites");
    expect(confirmation?.confirmLabel).toBe("Deactivate");
  });

  it("says an admin's unused invites are cancelled for good when deactivating them", () => {
    const body = userConfirmation(admin, { active: false })?.body;
    expect(body).toContain("logged out everywhere");
    expect(body).toContain("unused invites they sent are cancelled");
    expect(body).toContain("Reactivating them does not restore");
  });

  it("asks before demoting an active admin", () => {
    const confirmation = userConfirmation(admin, { role: "member", teamId: "t1" });
    expect(confirmation?.title).toBe("Change Ram from Admin to Member?");
    expect(confirmation?.body).toContain("unused invites they sent are cancelled");
  });

  it("does not ask for other changes", () => {
    expect(userConfirmation(member, { role: "team_lead" })).toBeNull();
    expect(userConfirmation(member, { teamId: "t2" })).toBeNull();
    expect(userConfirmation({ ...member, active: false }, { active: true })).toBeNull();
    expect(userConfirmation(admin, { teamId: "t2" })).toBeNull();
    // Their invites went when they were deactivated.
    expect(userConfirmation({ ...admin, active: false }, { role: "member" })).toBeNull();
  });
});

describe("projectChanges", () => {
  const project = { name: "Shop", clientName: "Acme", teamId: "t1", defaultAssigneeId: "gone" };
  const same = { name: "Shop", clientName: "Acme", teamId: "t1", defaultAssigneeId: "gone" };

  it("is null when nothing changed, including surrounding spaces", () => {
    expect(projectChanges(project, same)).toBeNull();
    expect(projectChanges(project, { ...same, name: "  Shop " })).toBeNull();
  });

  it("leaves out an unchanged default assignee, who may be deactivated", () => {
    expect(projectChanges(project, { ...same, name: "Shop app" })).toEqual({ name: "Shop app" });
  });

  it("sends each changed field", () => {
    expect(projectChanges(project, { ...same, clientName: "Beta", teamId: "t2" })).toEqual({
      clientName: "Beta",
      teamId: "t2",
    });
    expect(projectChanges(project, { ...same, defaultAssigneeId: "" })).toEqual({ defaultAssigneeId: null });
  });

  it("sends an emptied name, so the server can refuse it", () => {
    expect(projectChanges(project, { ...same, name: "" })).toEqual({ name: "" });
  });
});

describe("assigneeOptions", () => {
  const people = [
    { id: "a", name: "Asha", active: true },
    { id: "b", name: "Bikash", active: false },
    { id: "c", name: "Chitra", active: false },
  ];

  it("offers only active people", () => {
    expect(assigneeOptions(people, null)).toEqual([{ id: "a", label: "Asha" }]);
  });

  it("keeps a deactivated current assignee, marked", () => {
    expect(assigneeOptions(people, "b")).toEqual([
      { id: "a", label: "Asha" },
      { id: "b", label: "Bikash (deactivated)" },
    ]);
  });
});

describe("formatDateTime", () => {
  const date = new Date("2027-01-04T20:30:00Z");

  it("uses UTC and says so when the user has no time zone", () => {
    expect(formatDateTime(date, null)).toBe("4 Jan 2027, 20:30 UTC");
  });

  it("uses the user's time zone and names the offset", () => {
    expect(formatDateTime(date, "Asia/Kathmandu")).toBe("5 Jan 2027, 02:15 GMT+5:45");
  });

  it("falls back to UTC for a zone this runtime does not know", () => {
    expect(formatDateTime(date, "Mars/Base")).toBe("4 Jan 2027, 20:30 UTC");
  });
});
