import type { Metadata } from "next";
import Link from "next/link";
import { PageHeading, linkClass, panelClass } from "@/components/ui";
import { TypedBy } from "@/lib/typed";
import { requireUser } from "@/server/auth/guards";
import { CardDetails } from "./card-details";
import { loadCard } from "./load-card";

type Props = PageProps<"/boards/[id]/cards/[cardId]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id, cardId } = await params;
  const { card } = await loadCard(id, cardId);
  return { title: `${card.title} · Team Board` };
}

export default async function CardPage({ params }: Props) {
  const user = await requireUser();
  const { id, cardId } = await params;
  const view = await loadCard(id, cardId);

  return (
    <div className="max-w-xl space-y-4">
      <Link href={`/boards/${view.board.id}`} className={`${linkClass} wrap-anywhere`}>
        {view.board.name}
      </Link>
      <PageHeading>{view.card.title}</PageHeading>
      <div className={`${panelClass} p-4`}>
        <TypedBy key={user.id} user={user.id}>
          <CardDetails view={view} />
        </TypedBy>
      </div>
    </div>
  );
}
