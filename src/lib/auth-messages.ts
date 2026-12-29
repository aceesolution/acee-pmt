// What the auth pages say for each failure. Kept apart from the pages so it can be tested.
import { ApiClientError, GENERIC_ERROR, errorMessage } from "./api-client";
import { PASSWORD_TOO_LONG, PASSWORD_TOO_SHORT } from "./password-policy";

export { GENERIC_ERROR };
export const RATE_LIMITED = "Too many attempts. Wait a few minutes and try again.";

/** A Better Auth failure. Status 0 means there was no answer. */
export type AuthError = { status: number; code?: string };

/** The error of an `authClient` call, which throws instead when the connection is lost. */
export async function authError(call: Promise<{ error: AuthError | null }>): Promise<AuthError | null> {
  try {
    return (await call).error;
  } catch {
    return { status: 0 };
  }
}

export function loginError({ status, code }: AuthError): string {
  if (status === 429) return RATE_LIMITED;
  // 401 also covers a deactivated account, which must read the same as a wrong password.
  if (status === 401 || code === "INVALID_EMAIL" || code === "PASSWORD_TOO_LONG") {
    return "Email or password is incorrect.";
  }
  return GENERIC_ERROR;
}

export function forgotPasswordError({ status, code }: AuthError): string {
  // The limit applies to every address alike, so saying so reveals nothing about accounts.
  if (status === 429) return RATE_LIMITED;
  // The address is checked before the account is looked up.
  if (code === "VALIDATION_ERROR") return "Enter a valid email address.";
  return GENERIC_ERROR;
}

export type ResetFailure = { kind: "link" } | { kind: "password" | "form"; message: string };

export function resetFailure({ status, code }: AuthError): ResetFailure {
  if (code === "INVALID_TOKEN" || code === "USER_NOT_FOUND") return { kind: "link" };
  if (code === "PASSWORD_TOO_SHORT") return { kind: "password", message: PASSWORD_TOO_SHORT };
  if (code === "PASSWORD_TOO_LONG") return { kind: "password", message: PASSWORD_TOO_LONG };
  return { kind: "form", message: status === 429 ? RATE_LIMITED : GENERIC_ERROR };
}

export type InviteFailure =
  | { kind: "link" | "form"; message: string }
  | { kind: "field"; field: "name" | "password"; message: string };

const DEAD_INVITE = "This invite link is invalid or has expired. Ask an admin for a new invite.";

/** `link` means this invite can no longer be used from here. */
export function inviteFailure(err: unknown): InviteFailure {
  const message = errorMessage(err);
  if (!(err instanceof ApiClientError)) return { kind: "form", message };
  if (err.code === "NOT_FOUND") return { kind: "link", message: DEAD_INVITE };
  // The email has an account already, so a new invite would not help.
  if (err.code === "CONFLICT") return { kind: "link", message };
  if (err.code === "VALIDATION_FAILED") {
    const field = (err.details.issues as { path: string }[] | undefined)?.[0]?.path;
    if (field === "name" || field === "password") return { kind: "field", field, message };
    // The token's own message is written for developers.
    if (field === "token") return { kind: "link", message: DEAD_INVITE };
  }
  return { kind: "form", message };
}

/** Fixed words only: never text from the address. */
export function loginNotice(params: { get(name: string): string | null }): string | null {
  if (params.get("reset") === "1") return "Password changed. Log in with your new password.";
  if (params.get("created") === "1") return "Account created. Log in.";
  return null;
}
