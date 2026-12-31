import { afterEach, expect, it, vi } from "vitest";
import { MAYBE_SAVED, changeBoard } from "@/app/(app)/boards/[id]/change-board";
import { setPageUser } from "@/lib/api-client";

afterEach(() => {
  setPageUser("");
  vi.unstubAllGlobals();
});

it("looks for a lost change in the name of the person who sent it", async () => {
  setPageUser("u1");
  const refused = { error: { code: "CONFLICT", message: "Someone else", details: { otherUser: true } } };
  const fetch = vi.fn().mockImplementationOnce(async () => {
    setPageUser("u2"); // The page of the next person came while the change was on its way.
    throw new TypeError("Failed to fetch");
  });
  fetch.mockImplementation(async (_url, { headers }) =>
    headers["x-page-user"] === "u1" ? Response.json(refused, { status: 409 }) : Response.json({}),
  );
  vi.stubGlobal("fetch", fetch);
  await expect(changeBoard("b1", "/cards/c1", { method: "PATCH", body: {} })).rejects.toMatchObject({
    message: `Someone else has logged in. ${MAYBE_SAVED}`,
    details: { otherUser: true },
  });
});
