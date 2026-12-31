import type { Metadata } from "next";
import { OfflineNotice } from "@/components/offline-notice";
import { TypedBy } from "@/lib/typed";
import { requireUser } from "@/server/auth/guards";
import { Announcer } from "./announcer";
import { AppNav } from "./app-nav";
import { SessionRefresh } from "./session-refresh";
import { SignOutButton } from "./sign-out-button";

export const metadata: Metadata = { robots: { index: false } };

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();

  return (
    // A page with a data-wide element gets the full width, and exactly the height of the screen.
    <div className="group/app flex min-h-dvh flex-col has-data-wide:h-dvh">
      <header className="border-be border-line bg-card">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 px-4 group-has-data-wide/app:max-w-none sm:px-6">
          <AppNav isAdmin={user.role === "admin"} />
          <div className="ms-auto flex min-w-0 flex-1 items-center justify-end gap-3 py-2 text-sm">
            <span className="min-w-0 text-end wrap-anywhere">{user.name}</span>
            <SignOutButton />
          </div>
        </div>
      </header>
      <OfflineNotice />
      <Announcer>
        <main className="mx-auto w-full max-w-5xl px-4 pbs-6 pbe-24 has-data-wide:flex has-data-wide:min-h-0 has-data-wide:max-w-none has-data-wide:flex-1 has-data-wide:flex-col has-data-wide:p-0 sm:px-6">
          <TypedBy key={user.id} user={user.id}>
            {children}
          </TypedBy>
        </main>
      </Announcer>
      <SessionRefresh />
    </div>
  );
}
