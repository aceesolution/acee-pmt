import type { Role } from "@/lib/roles";
import { getAuth } from "./auth";

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
  teamId: string | null;
  active: boolean;
};

/** Reads the session from a cookie (web) or an `Authorization: Bearer` token (apps). */
export async function getSessionUser(headers: Headers): Promise<SessionUser | null> {
  const result = await getAuth().api.getSession({ headers });
  if (!result) return null;
  const u = result.user;
  if (!u.active) return null;
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role as Role,
    teamId: (u.teamId as string | null | undefined) ?? null,
    active: u.active,
  };
}
