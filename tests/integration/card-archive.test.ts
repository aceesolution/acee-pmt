import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { GET as GET_ARCHIVED } from "@/app/api/v1/boards/[id]/archived/route";
import { GET as GET_BOARD } from "@/app/api/v1/boards/[id]/route";
import { PATCH } from "@/app/api/v1/cards/[id]/route";
import { db } from "@/db/client";
import { activity, boards, cards, user } from "@/db/schema";
import { insertBoard, insertCard, insertColumn, insertTeam, waitForBlocked } from "./helpers/db";
import { call } from "./helpers/http";
import { loginAs } from "./helpers/users";

const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";
const PAST = new Date("2026-01-02T03:04:05.000Z");
const LATER = new Date("2026-02-02T03:04:05.000Z");

type Headers = Record<string, string>;

const update = (headers: Headers, id: string, body: object) =>
  call(PATCH, { method: "PATCH", headers, params: { id }, body: { version: 1, ...body } });
const archived = (headers: Headers, id: string) => call(GET_ARCHIVED, { headers, params: { id } });

/** A board with the cards A and B in To Do, and the archived card Old, whose place is before theirs. */
async function setup(values?: Partial<typeof boards.$inferInsert>) {
  const team = await insertTeam("Development");
  const lead = await loginAs("team_lead", { teamId: team.id });
  const board = await insertBoard(team.id, lead.user.id, values);
  const todo = await insertColumn(board.id, "To Do", "a0");
  const old = await insertCard(todo, lead.user.id, { title: "Old", position: "a0", archivedAt: PAST });
  const a = await insertCard(todo, lead.user.id, { title: "A", position: "a1" });
  const b = await insertCard(todo, lead.user.id, { title: "B", position: "a2" });
  return { team, lead, board, todo, old, a, b };
}

const allCards = () => db.select().from(cards).orderBy(cards.position, cards.id);
const history = () =>
  db.select({ cardId: activity.cardId, type: activity.type, data: activity.data }).from(activity).orderBy(activity.createdAt);
const shownTitles = async (headers: Headers, boardId: string) =>
  (await call(GET_BOARD, { headers, params: { id: boardId } })).body.cards.map((card: { title: string }) => card.title);

describe("archiving and restoring a card", () => {
  it("archives it, which takes it off the board", async () => {
    const { lead, board, a } = await setup();
    const res = await update(lead.headers, a.id, { archived: true });
    expect(res.status).toBe(200);
    expect(res.body.card).toMatchObject({ id: a.id, archivedAt: expect.any(String), version: 2 });
    expect(await shownTitles(lead.headers, board.id)).toEqual(["B"]);
    expect(await history()).toEqual([{ cardId: a.id, type: "card.archived", data: { title: "A" } }]);
  });

  it("restores it at the bottom of its list", async () => {
    const { lead, board, old } = await setup();
    const res = await update(lead.headers, old.id, { archived: false });
    expect(res.status).toBe(200);
    expect(res.body.card).toMatchObject({ archivedAt: null, version: 2 });
    expect(await shownTitles(lead.headers, board.id)).toEqual(["A", "B", "Old"]);
    expect(await history()).toEqual([{ cardId: old.id, type: "card.restored", data: { title: "Old" } }]);
  });

  it("keeps the completion date of a card restored into Done", async () => {
    const { lead, board } = await setup();
    const done = await insertColumn(board.id, "Done", "a1", { isDone: true });
    const card = await insertCard(done, lead.user.id, { completedAt: PAST, archivedAt: LATER });
    const res = await update(lead.headers, card.id, { archived: false });
    expect(res.body.card).toMatchObject({ completedAt: PAST.toISOString(), archivedAt: null });
  });

  it("can restore and rename it in one request, and rename and archive it", async () => {
    const { lead, old } = await setup();
    expect((await update(lead.headers, old.id, { archived: false, title: "New" })).status).toBe(200);
    expect((await update(lead.headers, old.id, { version: 2, archived: true, title: "Newer" })).status).toBe(200);
    expect((await history()).map((row) => row.type)).toEqual([
      "card.renamed",
      "card.restored",
      "card.renamed",
      "card.archived",
    ]);
  });

  it("writes nothing when nothing changes, and keeps the first date", async () => {
    const { lead, old, a } = await setup();
    const before = await allCards();
    const res = await update(lead.headers, old.id, { archived: true });
    expect(res.status).toBe(200);
    expect(res.body.card.archivedAt).toBe(PAST.toISOString());
    expect((await update(lead.headers, a.id, { archived: false })).status).toBe(200);
    expect(await allCards()).toEqual(before);
    expect(await history()).toEqual([]);
  });

  it("gives two cards restored at once different places", async () => {
    const { lead, todo, old } = await setup();
    const older = await insertCard(todo, lead.user.id, { position: "a0", archivedAt: PAST });
    const results = await Promise.all([old, older].map((card) => update(lead.headers, card.id, { archived: false })));
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    expect(new Set((await allCards()).map((card) => card.position)).size).toBe(4);
  });

  it("answers 409 when its list is archived", async () => {
    const { lead, board } = await setup();
    const list = await insertColumn(board.id, "Old list", "a1", { archivedAt: PAST });
    const card = await insertCard(list, lead.user.id, { archivedAt: PAST });
    expect((await update(lead.headers, card.id, { archived: false })).status).toBe(409);
    expect(await history()).toEqual([]);
  });

  it.each([{ title: "New" }, { title: "New", archived: true }])("answers 409 to a change of an archived card: %j", async (body) => {
    const { lead, old } = await setup();
    expect((await update(lead.headers, old.id, body)).status).toBe(409);
    expect(await history()).toEqual([]);
  });

  it("answers a stale version with 409 and the current card", async () => {
    const { lead, a } = await setup();
    const res = await update(lead.headers, a.id, { version: 2, archived: true });
    expect(res.status).toBe(409);
    expect(res.body.error.details.card).toMatchObject({ id: a.id, version: 1, archivedAt: null });
  });

  it.each(["true", null])("rejects the archived value %j with 422", async (value) => {
    const { lead, a } = await setup();
    const res = await update(lead.headers, a.id, { archived: value });
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues.map((issue: { path: string }) => issue.path)).toEqual(["archived"]);
  });

  it("answers 409 on a closed board, but 403 to someone who may not archive", async () => {
    const { team, lead, a } = await setup({ closedAt: PAST });
    const member = await loginAs("member", { teamId: team.id });
    expect((await update(lead.headers, a.id, { archived: true })).status).toBe(409);
    expect((await update(member.headers, a.id, { archived: true })).status).toBe(403);
  });

  it.each([
    ["admin", 200, 200],
    ["team_lead", 200, 403],
    ["member", 403, 403],
    ["front_desk", 403, 403],
  ] as const)("answers a %s with %i on their own team and %i on another", async (role, own, other) => {
    const { team, old, a } = await setup();
    const insider = await loginAs(role, { teamId: team.id });
    const outsider = await loginAs(role, { teamId: (await insertTeam("Media")).id });
    expect((await update(insider.headers, a.id, { archived: true, title: "New" })).status).toBe(own);
    expect((await update(outsider.headers, old.id, { archived: false })).status).toBe(other);
    expect(new Set((await history()).map((row) => row.cardId)).size).toBe([own, other].filter((s) => s === 200).length);
  });

  it("is refused when the lead is demoted while the request is in flight", async () => {
    const { lead, a } = await setup();
    const { response } = await db.transaction(async (tx) => {
      await tx.update(user).set({ role: "member" }).where(eq(user.id, lead.user.id));
      const pending = update(lead.headers, a.id, { archived: true });
      await waitForBlocked(1);
      return { response: pending };
    });
    expect((await response).status).toBe(403);
    expect(await history()).toEqual([]);
  });
});

describe("the archive of a board", () => {
  it("returns archived lists and cards only, newest first", async () => {
    const { lead, team, board, old } = await setup();
    const first = await insertColumn(board.id, "First", "a1", { archivedAt: PAST });
    const second = await insertColumn(board.id, "Second", "a2", { archivedAt: LATER });
    const newer = await insertCard(first, lead.user.id, { title: "Newer", archivedAt: LATER });
    const other = await insertColumn((await insertBoard(team.id, lead.user.id)).id, "Other", "a0", { archivedAt: PAST });
    await insertCard(other, lead.user.id, { archivedAt: PAST });

    const res = await archived(lead.headers, board.id);
    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(["cards", "columns"]);
    expect(res.body.columns).toEqual(
      [second, first].map(({ id, boardId, name, isDone, wipLimit, archivedAt }) => ({
        id,
        boardId,
        name,
        isDone,
        wipLimit,
        archivedAt: archivedAt!.toISOString(),
      })),
    );
    expect(res.body.cards.map((card: { id: string }) => card.id)).toEqual([newer.id, old.id]);
    expect(Object.keys(res.body.cards[0]).sort()).toEqual([
      "archivedAt",
      "boardId",
      "columnId",
      "completedAt",
      "createdAt",
      "createdBy",
      "id",
      "projectId",
      "title",
      "updatedAt",
      "version",
    ]);
  });

  it.each(["admin", "team_lead", "member", "front_desk"] as const)(
    "lets a %s see the archive of another team's closed board",
    async (role) => {
      const { board } = await setup({ closedAt: PAST });
      const { headers } = await loginAs(role, { teamId: (await insertTeam("Media")).id });
      expect((await archived(headers, board.id)).body.cards).toHaveLength(1);
    },
  );

  it.each([
    ["no session", 401, UNKNOWN_ID, false],
    ["an id that is not a UUID", 422, "board", true],
    ["an unknown id", 404, UNKNOWN_ID, true],
  ])("answers %s with %i", async (_case, status, id, signedIn) => {
    const { headers } = await loginAs("admin");
    expect((await archived(signedIn ? headers : {}, id)).status).toBe(status);
  });
});
