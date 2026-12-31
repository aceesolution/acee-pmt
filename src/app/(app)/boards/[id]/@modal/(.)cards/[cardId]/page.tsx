import { TypedBy } from "@/lib/typed";
import { requireUser } from "@/server/auth/guards";
import { CardDialog } from "../../../cards/[cardId]/card-dialog";
import { loadCard } from "../../../cards/[cardId]/load-card";

export { generateMetadata } from "../../../cards/[cardId]/page";

export default async function CardPopUp({ params }: PageProps<"/boards/[id]/cards/[cardId]">) {
  const user = await requireUser();
  const { id, cardId } = await params;
  return (
    <TypedBy key={user.id} user={user.id}>
      <CardDialog view={await loadCard(id, cardId)} />
    </TypedBy>
  );
}
