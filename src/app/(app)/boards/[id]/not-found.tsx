import Link from "next/link";
import { PageHeading, linkClass } from "@/components/ui";

export default function BoardNotFound() {
  return (
    <div className="space-y-3">
      <PageHeading>Board not found</PageHeading>
      <p>The link may be wrong or incomplete.</p>
      <Link href="/" className={linkClass}>
        See all boards
      </Link>
    </div>
  );
}
