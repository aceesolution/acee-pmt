import type { Role } from "@/lib/roles";
import { ApiError } from "@/server/http/errors";

export type Actor = { id: string; role: Role; teamId: string | null };

export type Action =
  | "users.view"
  | "users.manage"
  | "invites.manage"
  | "teams.view"
  | "teams.manage"
  | "projects.view"
  | "projects.manage"
  | "boards.view";

const anyone = () => true;
const isAdmin = (a: Actor) => a.role === "admin";

const rules: Record<Action, (actor: Actor) => boolean> = {
  "users.view": anyone,
  "users.manage": isAdmin,
  "invites.manage": isAdmin,
  "teams.view": anyone,
  "teams.manage": isAdmin,
  "projects.view": anyone,
  "projects.manage": isAdmin,
  "boards.view": anyone,
};

export function can(actor: Actor, action: Action): boolean {
  return rules[action](actor);
}

export function assertCan(actor: Actor, action: Action): void {
  if (!can(actor, action)) {
    throw new ApiError("FORBIDDEN", "You don't have permission to do this");
  }
}

export type TeamAction = "boards.manage" | "lists.manage" | "cards.create" | "cards.edit" | "cards.archive";

const isLead = (a: Actor) => a.role === "team_lead";
const isLeadOrMember = (a: Actor) => isLead(a) || a.role === "member";

/** Who may act on their own team's boards, and who on every board. */
const teamRules: Record<TeamAction, { own: (actor: Actor) => boolean; every: (actor: Actor) => boolean }> = {
  "boards.manage": { own: isLead, every: isAdmin },
  "lists.manage": { own: isLead, every: isAdmin },
  "cards.create": { own: isLeadOrMember, every: (a) => isAdmin(a) || a.role === "front_desk" },
  "cards.edit": { own: isLeadOrMember, every: isAdmin },
  "cards.archive": { own: isLead, every: isAdmin },
};

export function canOnTeam(actor: Actor, action: TeamAction, teamId: string): boolean {
  const rule = teamRules[action];
  return rule.every(actor) || (actor.teamId === teamId && rule.own(actor));
}

export function assertCanOnTeam(actor: Actor, action: TeamAction, teamId: string): void {
  if (!canOnTeam(actor, action, teamId)) {
    throw new ApiError("FORBIDDEN", "You don't have permission to do this");
  }
}
