import { authClient } from "./auth-client";
import { type AuthError, authError } from "./auth-messages";
import { loggedInAs } from "./typed";

/** The only way to log in, so that the other tabs hear about it. Gives the error, or null. */
export async function signIn(email: string, password: string): Promise<AuthError | null> {
  const answer = authClient.signIn.email({ email, password });
  const failed = await authError(answer);
  const user = failed ? undefined : (await answer).data?.user.id;
  if (user) loggedInAs(user);
  return failed;
}
