import { TypedBy } from "@/lib/typed";
import { requireUser } from "@/server/auth/guards";

/** Without this, a link to the board would leave the card open. */
export default async function NoCard() {
  const user = await requireUser();
  return <TypedBy key={user.id} user={user.id} />;
}
