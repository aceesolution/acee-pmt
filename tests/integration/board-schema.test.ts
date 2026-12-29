import { describe, expect, it } from "vitest";
import { db } from "@/db/client";
import { boards, cards, columns } from "@/db/schema";
import { insertTeam } from "./helpers/db";
import { createUser } from "./helpers/users";

async function setup() {
  const team = await insertTeam("Development");
  const creator = await createUser({ role: "admin" });
  const board = () =>
    db
      .insert(boards)
      .values({ teamId: team.id, name: "Website", createdBy: creator.id })
      .returning()
      .then(([row]) => row);
  return { creator, board };
}

const insertColumn = (boardId: string, values: Partial<typeof columns.$inferInsert> = {}) =>
  db
    .insert(columns)
    .values({ boardId, name: "To Do", position: "a0", ...values })
    .returning()
    .then(([row]) => row);

const violates = (constraint: string) => ({ cause: { constraint } });

describe("columns", () => {
  it("refuses a second active Done list on a board", async () => {
    const { board } = await setup();
    const { id } = await board();
    await insertColumn(id, { isDone: true });

    await expect(insertColumn(id, { isDone: true })).rejects.toMatchObject(violates("columns_one_done_per_board"));
  });

  it("allows another Done list when the first is archived", async () => {
    const { board } = await setup();
    const { id } = await board();
    await insertColumn(id, { isDone: true, archivedAt: new Date() });

    await expect(insertColumn(id, { isDone: true })).resolves.toMatchObject({ isDone: true });
  });

  it("allows a Done list on each board", async () => {
    const { board } = await setup();
    await insertColumn((await board()).id, { isDone: true });

    await expect(insertColumn((await board()).id, { isDone: true })).resolves.toMatchObject({ isDone: true });
  });

  it("sorts positions by byte order", async () => {
    const { board } = await setup();
    const { id } = await board();
    for (const position of ["a1", "Zz", "a0V", "a0"]) await insertColumn(id, { position });

    const rows = await db.select({ position: columns.position }).from(columns).orderBy(columns.position);
    expect(rows.map((row) => row.position)).toEqual(["Zz", "a0", "a0V", "a1"]);
  });

  it.each([0, 1000])("refuses a list limit of %i", async (wipLimit) => {
    const { board } = await setup();
    const { id } = await board();

    await expect(insertColumn(id, { wipLimit })).rejects.toMatchObject(violates("columns_wip_limit_range"));
  });

  it.each([null, 1, 999])("allows a list limit of %s", async (wipLimit) => {
    const { board } = await setup();
    const { id } = await board();

    await expect(insertColumn(id, { wipLimit })).resolves.toMatchObject({ wipLimit });
  });
});

describe("cards", () => {
  it("refuses a card whose list is on another board", async () => {
    const { creator, board } = await setup();
    const own = await board();
    const other = await insertColumn((await board()).id);

    await expect(
      db
        .insert(cards)
        .values({ boardId: own.id, columnId: other.id, title: "Fix login", position: "a0", createdBy: creator.id }),
    ).rejects.toMatchObject(violates("cards_column_on_same_board_fk"));
  });
});
