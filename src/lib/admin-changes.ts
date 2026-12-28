// What the admin pages send and ask before sending. Kept apart from the pages so it can be tested.
import { type Role, roleLabels } from "./roles";

export type UserPatch = { role?: Role; teamId?: string | null; active?: boolean };

/** The fields the admin changed, or null. `teamId` "" in the draft means no team. */
export function userChanges(
  current: { role: Role; teamId: string | null },
  draft: { role: Role; teamId: string },
): UserPatch | null {
  const teamId = draft.teamId || null;
  const patch: UserPatch = {};
  if (draft.role !== current.role) patch.role = draft.role;
  if (teamId !== current.teamId) patch.teamId = teamId;
  return Object.keys(patch).length ? patch : null;
}

export type Confirmation = { title: string; body: string; confirmLabel: string };

/** What to ask before sending a patch that is hard to take back, or null to send it at once. */
export function userConfirmation(
  user: { name: string; role: Role; active: boolean },
  patch: UserPatch,
): Confirmation | null {
  // A deactivated admin's invites are gone already, so only an active one has anything to lose.
  const activeAdmin = user.role === "admin" && user.active;

  if (patch.active === false) {
    const invites = activeAdmin
      ? " The unused invites they sent are cancelled. Reactivating them does not restore those invites."
      : "";
    return {
      title: `Deactivate ${user.name}?`,
      body: `They are logged out everywhere and can't log in until reactivated.${invites}`,
      confirmLabel: "Deactivate",
    };
  }
  if (activeAdmin && patch.role && patch.role !== "admin") {
    return {
      title: `Change ${user.name} from ${roleLabels.admin} to ${roleLabels[patch.role]}?`,
      body: "They can no longer manage users, teams and projects, and the unused invites they sent are cancelled. Making them an admin again does not restore those invites.",
      confirmLabel: "Change role",
    };
  }
  return null;
}

export type ProjectFields = {
  name: string;
  clientName: string;
  teamId: string;
  defaultAssigneeId: string | null;
};
export type ProjectDraft = { name: string; clientName: string; teamId: string; defaultAssigneeId: string };

/**
 * The fields the admin changed, or null. An unchanged default assignee is left out, because the
 * server refuses a deactivated one even when it is only sent again.
 */
export function projectChanges(current: ProjectFields, draft: ProjectDraft): Partial<ProjectFields> | null {
  const patch: Partial<ProjectFields> = {};
  // The server stores names trimmed.
  if (draft.name.trim() !== current.name) patch.name = draft.name;
  if (draft.clientName.trim() !== current.clientName) patch.clientName = draft.clientName;
  if (draft.teamId !== current.teamId) patch.teamId = draft.teamId;
  const defaultAssigneeId = draft.defaultAssigneeId || null;
  if (defaultAssigneeId !== current.defaultAssigneeId) patch.defaultAssigneeId = defaultAssigneeId;
  return Object.keys(patch).length ? patch : null;
}

export type Person = { id: string; name: string; active: boolean };

/** Active people, plus the current assignee if deactivated, so they do not look unassigned. */
export function assigneeOptions(people: Person[], currentId: string | null): { id: string; label: string }[] {
  return people
    .filter((person) => person.active || person.id === currentId)
    .map((person) => ({ id: person.id, label: person.active ? person.name : `${person.name} (deactivated)` }));
}

/**
 * Such as "4 Jan 2027, 20:30 UTC". The zone is always named. Call on the server: browsers may word
 * the same date differently, which breaks hydration.
 */
export function formatDateTime(date: Date, timeZone: string | null): string {
  const format = (zone: string) =>
    new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone: zone,
      timeZoneName: "short",
    }).format(date);
  try {
    return format(timeZone ?? "UTC");
  } catch {
    return format("UTC");
  }
}
