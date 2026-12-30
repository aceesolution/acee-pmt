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
  const [stale, setStale] = useState(false);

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
        setStale(false);
      });
    }, RETRY_MS);
    return () => {
      done = true;
      clearInterval(timer);
    };
  }, [stale, boardId, router]);

  return { stale, markStale: () => setStale(true) };
}
