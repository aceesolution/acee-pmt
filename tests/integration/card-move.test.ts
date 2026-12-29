import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { PATCH } from "@/app/api/v1/cards/[id]/move/route";
import { db } from "@/db/client";
import { activity, boards, cards, user } from "@/db/schema";
import { insertBoard, insertCard, insertColumn, insertTeam, waitForBlocked } from "./helpers/db";
import { call } from "./helpers/http";
import { loginAs } from "./helpers/users";

const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";
const PAST = new Date("2026-01-02T03:04:05.000Z");

type Headers = Record<string, string>;

const move = (headers: Headers, id: string, body: unknown) =>
  call(PATCH, { method: "PATCH", headers, params: { id }, body });

/** A board with the lists To Do (cards A, B, C), Review (empty) and Done (card D, completed). */
async function setup(values?: Partial<typeof boards.$inferInsert>) {
  const team = await insertTeam("Development");
  const member = await loginAs("member", { teamId: team.id });
  const board = await insertBoard(team.id, member.user.id, values);
  const todo = await insertColumn(board.id, "To Do", "a0");
  const review = await insertColumn(board.id, "Review", "a1");
  const done = await insertColumn(board.id, "Done", "a2", { isDone: true });
  const a = await insertCard(todo, member.user.id, { title: "A", position: "a0" });
  const b = await insertCard(todo, member.user.id, { title: "B", position: "a1" });
  const c = await insertCard(todo, member.user.id, { title: "C", position: "a2" });
  const d = await insertCard(done, member.user.id, { title: "D", position: "a0", completedAt: PAST });
  return { team, member, board, todo, review, done, a, b, c, d };
}

const allCards = () => db.select().from(cards).orderBy(cards.id);
const history = () => db.select().from(activity);

/** The titles of a list's active cards, in order. */
async function titles(columnId: string) {
  const rows = await db.select().from(cards).where(eq(cards.columnId, columnId)).orderBy(cards.position);
  return rows.filter((card) => !card.archivedAt).map((card) => card.title);
}

describe("moving a card", () => {
  it("moves it within its list, adds one to the version and records it", async () => {
    const { member, board, todo, a, c } = await setup();
    const res = await move(member.headers, c.id, { version: 1, columnId: todo.id, afterCardId: a.id });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      card: {
        id: c.id,
        boardId: board.id,
        columnId: todo.id,
        projectId: null,
        title: "C",
        version: 2,
        createdBy: member.user.id,
        completedAt: null,
        archivedAt: null,
        createdAt: c.createdAt.toISOString(),
        updatedAt: expect.any(String),
      },
    });
    expect(await titles(todo.id)).toEqual(["A", "C", "B"]);
    expect(await history()).toEqual([
      expect.objectContaining({
        boardId: board.id,
        cardId: c.id,
        actorId: member.user.id,
        type: "card.moved",
        data: { title: "C", fromColumnId: todo.id, from: "To Do", toColumnId: todo.id, to: "To Do" },
      }),
    ]);
  });

  it("moves it to the top and to the bottom", async () => {
    const { member, todo, a, c } = await setup();
    expect((await move(member.headers, c.id, { version: 1, columnId: todo.id, afterCardId: null })).status).toBe(200);
    expect(await titles(todo.id)).toEqual(["C", "A", "B"]);
    const last = (await db.select().from(cards).where(eq(cards.title, "B")))[0];
    expect((await move(member.headers, a.id, { version: 1, columnId: todo.id, afterCardId: last.id })).status).toBe(200);
    expect(await titles(todo.id)).toEqual(["C", "B", "A"]);
  });

  it("moves it into an empty list", async () => {
    const { member, todo, review, b } = await setup();
    const res = await move(member.headers, b.id, { version: 1, columnId: review.id, afterCardId: null });
    expect(res.body.card).toMatchObject({ columnId: review.id, completedAt: null });
    expect(await titles(todo.id)).toEqual(["A", "C"]);
    expect(await titles(review.id)).toEqual(["B"]);
  });

  it("completes it in the Done list and reopens it outside", async () => {
    const { member, todo, done, a, d } = await setup();
    const completed = await move(member.headers, a.id, { version: 1, columnId: done.id, afterCardId: d.id });
    expect(completed.body.card.completedAt).toEqual(expect.any(String));
    const reopened = await move(member.headers, a.id, { version: 2, columnId: todo.id, afterCardId: null });
    expect(reopened.body.card).toMatchObject({ completedAt: null, version: 3 });
  });

  it("keeps the date when it moves within the Done list", async () => {
    const { member, done, d } = await setup();
    const e = await insertCard(done, member.user.id, { title: "E", position: "a1", completedAt: PAST });
    const res = await move(member.headers, d.id, { version: 1, columnId: done.id, afterCardId: e.id });
    expect(res.body.card.completedAt).toBe(PAST.toISOString());
    expect(await titles(done.id)).toEqual(["E", "D"]);
  });

  it("writes nothing when it is already there", async () => {
    const { member, todo, a, b } = await setup();
    const before = await allCards();
    const res = await move(member.headers, b.id, { version: 1, columnId: todo.id, afterCardId: a.id });
    expect(res.status).toBe(200);
    expect(res.body.card.version).toBe(1);
    expect(await allCards()).toEqual(before);
    expect(await history()).toEqual([]);
  });

  it("keeps the order, and the other cards' versions, when the keys have grown too long", async () => {
    const { member, todo, review, a, d } = await setup();
    await db.update(cards).set({ position: `a0${"z".repeat(49)}` }).where(eq(cards.id, a.id));
    await db.update(cards).set({ columnId: review.id }).where(eq(cards.id, d.id));
    const res = await move(member.headers, d.id, { version: 1, columnId: todo.id, afterCardId: a.id });
    expect(res.status).toBe(200);
    expect(await titles(todo.id)).toEqual(["A", "D", "B", "C"]);
    const stored = await allCards();
    expect(Math.max(...stored.map((card) => card.position.length))).toBeLessThan(10);
    expect(stored.filter((card) => card.version !== 1).map((card) => card.id)).toEqual([d.id]);
  });

  it("gives two cards moved to one place at once different keys", async () => {
    const { member, review, a, b } = await setup();
    const results = await Promise.all(
      [a, b].map((card) => move(member.headers, card.id, { version: 1, columnId: review.id, afterCardId: null })),
    );
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    const moved = (await allCards()).filter((card) => card.columnId === review.id);
    expect(new Set(moved.map((card) => card.position)).size).toBe(2);
  });

  it("accepts one of two moves of the same card at once", async () => {
    const { member, review, done, a } = await setup();
    const results = await Promise.all(
      [review, done].map((list) => move(member.headers, a.id, { version: 1, columnId: list.id, afterCardId: null })),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await history()).toHaveLength(1);
  });
});

describe("refusing a move", () => {
  it("answers a stale version with 409 and the current card, before it checks the place", async () => {
    const { member, a } = await setup();
    await db.update(cards).set({ version: 2, title: "Newer" }).where(eq(cards.id, a.id));
    const res = await move(member.headers, a.id, { version: 1, columnId: UNKNOWN_ID, afterCardId: null });
    expect(res.status).toBe(409);
    expect(res.body.error.details.card).toMatchObject({ id: a.id, title: "Newer", version: 2 });
  });

  it("rejects a list that is not an active list of the board with 422", async () => {
    const { team, member, board, a } = await setup();
    const archived = await insertColumn(board.id, "Old", "a3", { archivedAt: PAST });
    const other = await insertColumn((await insertBoard(team.id, member.user.id)).id, "To Do", "a0");
    const before = await allCards();
    for (const columnId of [UNKNOWN_ID, archived.id, other.id]) {
      const res = await move(member.headers, a.id, { version: 1, columnId, afterCardId: null });
      expect(res.status).toBe(422);
      expect(res.body.error.details.issues).toEqual([{ path: "columnId", message: expect.any(String) }]);
    }
    expect(await allCards()).toEqual(before);
    expect(await history()).toEqual([]);
  });

  it("rejects a place that is not another active card of the list with 422", async () => {
    const { member, todo, a, d } = await setup();
    const archived = await insertCard(todo, member.user.id, { position: "a3", archivedAt: PAST });
    const before = await allCards();
    for (const afterCardId of [UNKNOWN_ID, a.id, d.id, archived.id]) {
      const res = await move(member.headers, a.id, { version: 1, columnId: todo.id, afterCardId });
      expect(res.status).toBe(422);
      expect(res.body.error.details.issues).toEqual([{ path: "afterCardId", message: expect.any(String) }]);
    }
    expect(await allCards()).toEqual(before);
    expect(await history()).toEqual([]);
  });

  it.each(["version", "columnId", "afterCardId"])("rejects a missing or wrong %s with 422", async (field) => {
    const { member, todo, a } = await setup();
    const body = { version: 1, columnId: todo.id, afterCardId: null };
    for (const value of [undefined, "wrong"]) {
      const res = await move(member.headers, a.id, { ...body, [field]: value });
      expect(res.status).toBe(422);
      expect(res.body.error.details.issues.map((issue: { path: string }) => issue.path)).toEqual([field]);
    }
  });

  it("answers 409 for an archived card", async () => {
    const { member, todo, review } = await setup();
    const old = await insertCard(todo, member.user.id, { position: "a3", archivedAt: PAST });
    const res = await move(member.headers, old.id, { version: 1, columnId: review.id, afterCardId: null });
    expect(res.status).toBe(409);
  });

  it("answers 409 on a closed board, but 403 to someone who may not change it", async () => {
    const { member, review, a } = await setup({ closedAt: PAST });
    const outsider = await loginAs("member", { teamId: (await insertTeam("Media")).id });
    const body = { version: 1, columnId: review.id, afterCardId: null };
    expect((await move(member.headers, a.id, body)).status).toBe(409);
    expect((await move(outsider.headers, a.id, body)).status).toBe(403);
    expect(await history()).toEqual([]);
  });

  it.each([
    ["admin", 200, 200],
    ["team_lead", 200, 403],
    ["member", 200, 403],
    ["front_desk", 403, 403],
  ] as const)("answers a %s with %i on their own team and %i on another", async (role, own, other) => {
    const { team, review, a, b } = await setup();
    const media = await insertTeam("Media");
    const insider = await loginAs(role, { teamId: team.id });
    const outsider = await loginAs(role, { teamId: media.id });
    const body = { version: 1, columnId: review.id, afterCardId: null };
    expect((await move(insider.headers, a.id, body)).status).toBe(own);
    expect((await move(outsider.headers, b.id, body)).status).toBe(other);
  });

  it("is refused when the member changes team while the request is in flight", async () => {
    const { member, review, a } = await setup();
    const media = await insertTeam("Media");
    const { response } = await db.transaction(async (tx) => {
      await tx.update(user).set({ teamId: media.id }).where(eq(user.id, member.user.id));
      const pending = move(member.headers, a.id, { version: 1, columnId: review.id, afterCardId: null });
      await waitForBlocked(1);
      return { response: pending };
    });
    expect((await response).status).toBe(403);
    expect(await history()).toEqual([]);
  });

  it.each([
    ["no session", 401, UNKNOWN_ID, false],
    ["an id that is not a UUID", 422, "card", true],
    ["an unknown id", 404, UNKNOWN_ID, true],
  ])("answers %s with %i", async (_case, status, id, signedIn) => {
    const { headers } = await loginAs("admin");
    const body = { version: 1, columnId: UNKNOWN_ID, afterCardId: null };
    expect((await move(signedIn ? headers : {}, id, body)).status).toBe(status);
  });
});
