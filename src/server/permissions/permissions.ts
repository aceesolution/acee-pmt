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
  | "projects.manage";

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
};

export function can(actor: Actor, action: Action): boolean {
  return rules[action](actor);
}

export function assertCan(actor: Actor, action: Action): void {
  if (!can(actor, action)) {
    throw new ApiError("FORBIDDEN", "You don't have permission to do this");
  }
}
