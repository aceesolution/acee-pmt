import { isAPIError } from "better-auth/api";
import type { Role } from "@/lib/roles";
import { getAuth } from "./auth";
import { isBearerRequest } from "./bearer";

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
  teamId: string | null;
  active: boolean;
};

/**
 * Reads the session from a cookie (web) or an `Authorization: Bearer` token (apps).
 *
 * Only bearer reads extend the session: a renewed cookie cannot be sent from here, and extending
 * the row alone would stop GET /api/auth/get-session from renewing the cookie.
 */
export async function getSessionUser(headers: Headers): Promise<SessionUser | null> {
  const result = await getAuth()
    .api.getSession({ headers, query: { disableRefresh: !isBearerRequest(headers) } })
    .catch((err: unknown) => {
      // The session was deleted while Better Auth was extending it. Other failures have the same code.
      const deleted = isAPIError(err) && err.status === "UNAUTHORIZED" && err.body?.code === "FAILED_TO_GET_SESSION";
      if (deleted) return null;
      throw err;
    });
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
