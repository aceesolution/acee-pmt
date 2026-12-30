"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { secondaryButtonClass } from "@/components/ui";
import { logOut } from "@/lib/app-errors";
import { authClient } from "@/lib/auth-client";
import { stopKeepingTyped } from "@/lib/typed";

export function SignOutButton() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onClick() {
    setPending(true);
    setError(null);
    const failed = await logOut(() => authClient.signOut());
    if (failed) {
      setPending(false);
      setError(failed);
      return;
    }
    // The next person at this computer must not find it.
    stopKeepingTyped();
    // Still pending: this page is on its way out.
    router.replace("/login");
    router.refresh();
  }

  return (
    <div className="relative shrink-0">
      <button type="button" disabled={pending} className={secondaryButtonClass} onClick={onClick}>
        Log out
      </button>
      {error && (
        // Over the page, under the button, so the header does not jump.
        <p
          role="alert"
          className="absolute inset-bs-full inset-e-0 z-20 mbs-2 w-64 rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-sm font-medium text-danger shadow-lg shadow-ink/10"
        >
          {error}
        </p>
      )}
    </div>
  );
}
