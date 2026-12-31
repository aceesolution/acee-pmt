export const GENERIC_ERROR = "Something went wrong. Try again.";

export class ApiClientError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly details: Record<string, unknown>,
  ) {
    super(message);
  }
}

let pageUser: string | undefined;

/** Whose page this is. The server refuses a call when someone else has logged in since. */
export function setPageUser(id: string): void {
  pageUser = id;
}

export const getPageUser = () => pageUser;

/** The call was refused because the page is not for the person who is logged in now. */
export const isOtherUser = (err: unknown) => err instanceof ApiClientError && err.details.otherUser === true;

/**
 * Browser-side call to /api/v1 with the session cookie. Throws ApiClientError on non-2xx, and when
 * there is no answer or the answer is not JSON (a proxy's error page). `user` is for a call that
 * belongs to an earlier one: the page can be someone else's by now.
 */
export async function api<T>(
  path: string,
  init: { method?: string; body?: unknown; user?: string } = {},
): Promise<T> {
  const user = init.user ?? pageUser;
  const hasBody = init.body !== undefined;
  let res: Response;
  let data;
  try {
    res = await fetch(`/api/v1${path}`, {
      method: init.method ?? "GET",
      headers: {
        ...(hasBody && { "content-type": "application/json" }),
        ...(user && { "x-page-user": user }),
      },
      body: hasBody ? JSON.stringify(init.body) : undefined,
      credentials: "same-origin",
    });
    if (res.status === 204) return undefined as T;
    data = await res.json();
  } catch {
    throw new ApiClientError("INTERNAL", GENERIC_ERROR, {});
  }
  if (!res.ok) {
    throw new ApiClientError(
      data?.error?.code ?? "INTERNAL",
      data?.error?.message ?? GENERIC_ERROR,
      data?.error?.details ?? {},
    );
  }
  return data as T;
}

const firstIssue = (err: ApiClientError) =>
  (err.details.issues as { path: string; message: string }[] | undefined)?.[0];

/** The field that `errorMessage` speaks about, as the API names it. */
export function errorField(err: unknown): string | undefined {
  return err instanceof ApiClientError ? firstIssue(err)?.path : undefined;
}

/** First field-level message from a VALIDATION_FAILED error, else the error message. */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiClientError && err.code !== "INTERNAL") {
    return firstIssue(err)?.message ?? err.message;
  }
  return GENERIC_ERROR;
}
