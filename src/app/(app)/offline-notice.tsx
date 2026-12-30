"use client";

import { useOffline } from "next/offline";

/** A link that is used while offline opens once the connection is back. Until then this says why nothing happens. */
export function OfflineNotice() {
  const offline = useOffline();
  return (
    <div role="status" className="sticky inset-bs-0 z-10">
      {offline && (
        <p className="border-be border-danger/30 bg-danger-soft px-4 py-2 text-center text-sm font-semibold text-danger">
          You are offline. The page continues when the connection is back.
        </p>
      )}
    </div>
  );
}
