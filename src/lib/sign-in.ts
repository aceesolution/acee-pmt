import { authClient } from "./auth-client";
import { type AuthError, authError } from "./auth-messages";
import { loggedInAs } from "./typed";

/** The only way to log in, so that the other tabs hear about it. Gives the error, or null. */
export async function signIn(email: string, password: string): Promise<AuthError | null> {
  const answer = authClient.signIn.email({ email, password });
  const failed = await authError(answer);
  if (failed) return failed;
  // A proxy can answer with a web page and status 200. Then `data` is its text.
  const user = (await answer).data?.user?.id;
  if (!user) return { status: 0 };
  loggedInAs(user);
  return null;
}
