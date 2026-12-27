export const roles = ["admin", "team_lead", "member", "front_desk"] as const;
export type Role = (typeof roles)[number];

export const roleLabels: Record<Role, string> = {
  admin: "Admin",
  team_lead: "Team lead",
  member: "Member",
  front_desk: "Front desk",
};

export function roleRequiresTeam(role: Role): boolean {
  return role === "team_lead" || role === "member";
}
