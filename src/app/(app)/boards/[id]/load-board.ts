import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { requireUser } from "@/server/auth/guards";
import { getBoard } from "@/server/boards/service";
import { ApiError } from "@/server/http/errors";
import { idSchema } from "@/server/http/id-schema";
import { assertCan } from "@/server/permissions/permissions";

/** Read once per render, for the title and the page. */
export const loadBoard = cache(async (rawId: string) => {
  const user = await requireUser();
  assertCan(user, "boards.view");
  const id = idSchema.safeParse(rawId);
  if (!id.success) notFound();
  // The pop-up of a card keeps the board's page only while the address of the board stays the same.
  if (id.data !== rawId) redirect(`/boards/${id.data}`);
  try {
    return { user, ...(await getBoard(user, id.data)) };
  } catch (err) {
    if (err instanceof ApiError && err.code === "NOT_FOUND") notFound();
    throw err;
  }
});
