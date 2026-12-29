const INTERVAL_MS = 5 * 60 * 1000;
const RETRY_MS = 30 * 1000;

/** Wraps get-session so that it can be called on every click and key press. After a failure it waits a shorter time. */
export function createSessionRenewal(getSession: () => Promise<{ error: unknown }>): () => Promise<void> {
  let running = false;
  let nextAt = 0;
  return async () => {
    if (running || Date.now() < nextAt) return;
    running = true;
    // The client reports an HTTP error in the result, and a lost connection can throw.
    const failed = await getSession().then(
      ({ error }) => Boolean(error),
      () => true,
    );
    nextAt = Date.now() + (failed ? RETRY_MS : INTERVAL_MS);
    running = false;
  };
}
