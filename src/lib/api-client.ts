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

/**
 * Browser-side call to /api/v1 with the session cookie. Throws ApiClientError on non-2xx, and when
 * there is no answer or the answer is not JSON (a proxy's error page).
 */
export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const hasBody = init.body !== undefined;
  let res: Response;
  let data;
  try {
    res = await fetch(`/api/v1${path}`, {
      method: init.method ?? "GET",
      headers: hasBody ? { "content-type": "application/json" } : undefined,
      body: hasBody ? JSON.stringify(init.body) : undefined,
      credentials: "same-origin",
      // Keeps an invite token out of the Referer. The page's `no-referrer` would also blank Origin,
      // which the server's cross-site check refuses.
      referrerPolicy: "strict-origin",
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

/** First field-level message from a VALIDATION_FAILED error, else the error message. */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiClientError && err.code !== "INTERNAL") {
    const issues = err.details.issues as { message: string }[] | undefined;
    return issues?.[0]?.message ?? err.message;
  }
  return GENERIC_ERROR;
}
