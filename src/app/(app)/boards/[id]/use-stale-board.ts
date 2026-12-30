import { useRouter } from "next/navigation";
import { startTransition, useEffect, useState } from "react";
import { GENERIC_ERROR, api, errorMessage } from "@/lib/api-client";

const RETRY_MS = 5000;

/**
 * For a change whose answer got lost while the board could not be reached either: the board shown may
 * be older than the change. Asks until there is an answer, then loads the board again. Doing that
 * without a connection would throw away what was typed.
 */
export function useStaleBoard(boardId: string) {
  const router = useRouter();
  // A new object for every lost answer: one that gets lost while the board loads needs another load.
  const [stale, setStale] = useState<object | null>(null);

  useEffect(() => {
    if (!stale) return;
    let done = false;
    const timer = setInterval(async () => {
      try {
        await api(`/boards/${boardId}`);
      } catch (err) {
        if (errorMessage(err) === GENERIC_ERROR) return;
      }
      if (done) return;
      done = true;
      // Together, so that the board is only called up to date once it is.
      startTransition(() => {
        router.refresh();
        setStale(null);
      });
    }, RETRY_MS);
    return () => {
      done = true;
      clearInterval(timer);
    };
  }, [stale, boardId, router]);

  return { stale: stale !== null, markStale: () => setStale({}) };
}
