import { errorSummary } from "@/server/jobs/error-summary";

/**
 * Signal handler that stops the worker once. Later signals do nothing, so that they cannot cut the
 * first stop short while it waits for an email that is being sent.
 */
export function createShutdown(stop: () => Promise<void>, exit: (code: number) => void) {
  let stopping = false;
  return async (): Promise<void> => {
    if (stopping) return;
    stopping = true;
    console.log("worker stopping");
    try {
      await stop();
    } catch (err) {
      console.error("worker stop failed", errorSummary(err));
      return exit(1);
    }
    exit(0);
  };
}
