// How the signed-in pages react to a failed call.
import { ApiClientError, errorField, errorMessage } from "./api-client";
import { type AuthError, authError } from "./auth-messages";

export const LOGOUT_FAILED = "Logging out failed. You are still logged in. Try again.";

export type ActionFailure = { kind: "signed-out" } | { kind: "message"; message: string; field?: string };

/** `field` is the input the message is about. `signed-out` means the session has ended, so the only way on is the login page. */
export function actionFailure(err: unknown): ActionFailure {
  if (err instanceof ApiClientError && err.code === "UNAUTHENTICATED") return { kind: "signed-out" };
  return { kind: "message", message: errorMessage(err), field: errorField(err) };
}

/** Null once the session has ended, else what to say while staying on the page. */
export async function logOut(signOut: () => Promise<{ error: AuthError | null }>): Promise<string | null> {
  const failed = await authError(Promise.resolve().then(signOut));
  return failed ? LOGOUT_FAILED : null;
}
