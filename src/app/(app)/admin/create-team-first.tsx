import Link from "next/link";

export function CreateTeamFirst({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-sm text-muted">
      There are no teams yet.{" "}
      <Link href="/admin/teams" className="font-semibold text-ink underline underline-offset-4">
        Create a team
      </Link>{" "}
      {children}
    </p>
  );
}
