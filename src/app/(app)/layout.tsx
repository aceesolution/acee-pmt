import type { Metadata } from "next";
import { requireUser } from "@/server/auth/guards";
import { Announcer } from "./announcer";
import { AppNav } from "./app-nav";
import { SessionRefresh } from "./session-refresh";
import { SignOutButton } from "./sign-out-button";

export const metadata: Metadata = { robots: { index: false } };

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();

  return (
    <div className="min-h-dvh">
      <header className="border-be border-line bg-card">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 px-4 sm:px-6">
          <AppNav isAdmin={user.role === "admin"} />
          <div className="ms-auto flex min-w-0 flex-1 items-center justify-end gap-3 py-2 text-sm">
            <span className="min-w-0 text-end wrap-anywhere">{user.name}</span>
            <SignOutButton />
          </div>
        </div>
      </header>
      <Announcer>
        <main className="mx-auto max-w-5xl px-4 pbs-6 pbe-24 sm:px-6">{children}</main>
      </Announcer>
      <SessionRefresh />
    </div>
  );
}
