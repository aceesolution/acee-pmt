import { requireUser } from "@/server/auth/guards";

/** Without this, a link to the board would leave the card open. */
export default async function NoCard() {
  await requireUser();
  return null;
}
