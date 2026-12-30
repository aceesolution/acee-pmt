import { ApiClientError, api } from "@/lib/api-client";

export const MAYBE_SAVED = "This may have been saved. Check the board before you try again.";

/** Whether the server may have made the change, although it did not say so. */
export const isUnanswered = (err: unknown) =>
  err instanceof ApiClientError && (err.code === "INTERNAL" || err.message === MAYBE_SAVED);

/**
 * Sends a change to a board. When its answer gets lost, the change may have been saved, so this looks
 * whether the server can be reached. If so it fails as a CONFLICT, which loads the board again. If not
 * it fails as usual: loading the page without a connection would throw away what was typed.
 */
export async function changeBoard<T>(boardId: string, path: string, init: { method: string; body?: unknown }) {
  try {
    return await api<T>(path, init);
  } catch (err) {
    if (!(err instanceof ApiClientError) || err.code !== "INTERNAL") throw err;
    await api(`/boards/${boardId}`);
    throw new ApiClientError("CONFLICT", MAYBE_SAVED, {});
  }
}
