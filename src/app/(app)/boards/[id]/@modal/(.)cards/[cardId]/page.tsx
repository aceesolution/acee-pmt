import { CardDialog } from "../../../cards/[cardId]/card-dialog";
import { loadCard } from "../../../cards/[cardId]/load-card";

export { generateMetadata } from "../../../cards/[cardId]/page";

export default async function CardPopUp({ params }: PageProps<"/boards/[id]/cards/[cardId]">) {
  const { id, cardId } = await params;
  return <CardDialog view={await loadCard(id, cardId)} />;
}
