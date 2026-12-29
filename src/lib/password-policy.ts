export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 128;

export type PasswordProblem = { field: "password" | "confirm"; message: string };

export const PASSWORD_TOO_SHORT = `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
export const PASSWORD_TOO_LONG = `Use ${MAX_PASSWORD_LENGTH} characters or fewer.`;

/** What a form says before sending. The server checks the length again. */
export function passwordProblem(password: string, confirm: string): PasswordProblem | null {
  if (password.length < MIN_PASSWORD_LENGTH) return { field: "password", message: PASSWORD_TOO_SHORT };
  if (password.length > MAX_PASSWORD_LENGTH) return { field: "password", message: PASSWORD_TOO_LONG };
  if (password !== confirm) return { field: "confirm", message: "The passwords don't match." };
  return null;
}
