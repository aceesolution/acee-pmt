import { and, eq, isNull } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { GET } from "@/app/api/v1/boards/[id]/route";
import { POST } from "@/app/api/v1/columns/[id]/make-done/route";
import { PATCH } from "@/app/api/v1/columns/[id]/move/route";
import { db } from "@/db/client";
import { activity, boards, cards, columns, user } from "@/db/schema";
import { insertBoard, insertColumn, insertTeam, waitForBlocked } from "./helpers/db";
import { call } from "./helpers/http";
import { loginAs } from "./helpers/users";

const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";
const PAST = new Date("2026-01-02T03:04:05.000Z");

type Headers = Record<string, string>;

const move = (headers: Headers, id: string, body: unknown) =>
  call(PATCH, { method: "PATCH", headers, params: { id }, body });
const makeDone = (headers: Headers, id: string) => call(POST, { method: "POST", headers, params: { id } });

/** A board with the active lists A, B, C and Done, and the archived list Old between A and B. */
async function setup(values?: Partial<typeof boards.$inferInsert>) {
  const team = await insertTeam("Development");
  const lead = await loginAs("team_lead", { teamId: team.id });
  const board = await insertBoard(team.id, lead.user.id, values);
  const a = await insertColumn(board.id, "A", "a0");
  const old = await insertColumn(board.id, "Old", "a1", { archivedAt: PAST });
  const b = await insertColumn(board.id, "B", "a2");
  const c = await insertColumn(board.id, "C", "a3");
  const done = await insertColumn(board.id, "Done", "a4", { isDone: true });
  return { team, lead, board, a, old, b, c, done };
}
type Setup = Awaited<ReturnType<typeof setup>>;
type ListKey = "a" | "b" | "c" | "done";

const allLists = () => db.select().from(columns).orderBy(columns.position);
const unchanged = ({ a, old, b, c, done }: Setup) => [a, old, b, c, done];
const history = () => db.select({ type: activity.type, data: activity.data }).from(activity);
const shownNames = async (headers: Headers, id: string) =>
  (await call(GET, { headers, params: { id } })).body.columns.map((l: { name: string }) => l.name);

describe("moving a list", () => {
  it.each<[string, ListKey, ListKey | null, string[]]>([
    ["to the front", "c", null, ["C", "A", "B", "Done"]],
    ["to the middle", "a", "b", ["B", "A", "C", "Done"]],
    ["to the end", "a", "done", ["B", "C", "Done", "A"]],
  ])("moves it %s", async (_label, moved, after, names) => {
    const data = await setup();
    const { lead, board } = data;
    const list = data[moved];
    const afterColumnId = after && data[after].id;
    const res = await move(lead.headers, list.id, { afterColumnId });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      column: { id: list.id, boardId: board.id, name: list.name, isDone: false, wipLimit: null, archivedAt: null },
    });
    expect(await shownNames(lead.headers, board.id)).toEqual(names);
    expect(await db.select().from(activity)).toEqual([
      expect.objectContaining({
        boardId: board.id,
        cardId: null,
        actorId: lead.user.id,
        type: "column.moved",
        data: { columnId: list.id, name: list.name },
      }),
    ]);
  });

  it.each<[string, ListKey, ListKey | null]>([["first", "a", null], ["in the middle", "b", "a"]])(
    "writes nothing when it is already there: %s",
    async (_label, moved, after) => {
      const data = await setup();
      const res = await move(data.lead.headers, data[moved].id, { afterColumnId: after && data[after].id });
      expect(res.status).toBe(200);
      expect(await allLists()).toEqual(unchanged(data));
      expect(await history()).toEqual([]);
    },
  );

  it("rejects a place that is not another active list of the board with 422", async () => {
    const data = await setup();
    const otherBoard = await insertBoard(data.team.id, data.lead.user.id);
    const foreign = await insertColumn(otherBoard.id, "Foreign", "a5");
    for (const afterColumnId of [data.a.id, data.old.id, foreign.id, UNKNOWN_ID]) {
      const res = await move(data.lead.headers, data.a.id, { afterColumnId });
      expect(res.status).toBe(422);
      expect(res.body.error.details.issues).toEqual([{ path: "afterColumnId", message: expect.any(String) }]);
    }
    expect(await allLists()).toEqual([...unchanged(data), foreign]);
    expect(await history()).toEqual([]);
  });

  it.each([["no place", {}], ["a place that is not a UUID", { afterColumnId: "a" }]])(
    "rejects %s with 422",
    async (_label, body) => {
      const { lead, a } = await setup();
      const res = await move(lead.headers, a.id, body);
      expect(res.status).toBe(422);
      expect(res.body.error.details.issues).toEqual([{ path: "afterColumnId", message: expect.any(String) }]);
    },
  );

  it("gives two lists moved to one place at once different keys", async () => {
    const { lead, a, b, done } = await setup();
    const results = await Promise.all([a, b].map((l) => move(lead.headers, l.id, { afterColumnId: done.id })));
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    expect(new Set((await allLists()).map((l) => l.position)).size).toBe(5);
  });
});

describe("moving the Done marker", () => {
  const addCard = async (list: typeof columns.$inferSelect, createdBy: string, values: Partial<typeof cards.$inferInsert>) => {
    const [card] = await db
      .insert(cards)
      .values({ title: "Card", position: "a0", ...values, boardId: list.boardId, columnId: list.id, createdBy })
      .returning();
    return card;
  };
  const storedCard = async (id: string) => (await db.select().from(cards).where(eq(cards.id, id)))[0];

  it("marks the list, completes its cards and reopens those of the old one, archived ones too", async () => {
    const { lead, board, a, b, done } = await setup();
    const by = lead.user.id;
    const nowDone = [await addCard(b, by, {}), await addCard(b, by, { archivedAt: PAST })];
    const reopened = [
      await addCard(done, by, { completedAt: PAST }),
      await addCard(done, by, { completedAt: PAST, archivedAt: PAST }),
    ];
    const other = await addCard(a, by, {});

    const res = await makeDone(lead.headers, b.id);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      column: { id: b.id, boardId: board.id, name: "B", isDone: true, wipLimit: null, archivedAt: null },
    });
    expect((await allLists()).filter((l) => l.isDone).map((l) => l.id)).toEqual([b.id]);
    for (const { id } of nowDone) {
      expect(await storedCard(id)).toMatchObject({ completedAt: expect.any(Date), version: 1 });
    }
    for (const { id } of reopened) expect(await storedCard(id)).toMatchObject({ completedAt: null, version: 1 });
    expect(await storedCard(other.id)).toEqual(other);
    expect(await history()).toEqual([
      { type: "column.made_done", data: { columnId: b.id, name: "B", fromColumnId: done.id, from: "Done" } },
    ]);
  });

  it("writes nothing when the list is already Done", async () => {
    const data = await setup();
    const card = await addCard(data.done, data.lead.user.id, { completedAt: PAST });
    expect((await makeDone(data.lead.headers, data.done.id)).status).toBe(200);
    expect(await allLists()).toEqual(unchanged(data));
    expect(await storedCard(card.id)).toEqual(card);
    expect(await history()).toEqual([]);
  });

  it("leaves one Done list after two requests at once", async () => {
    const { lead, a, b } = await setup();
    const results = await Promise.all([a, b].map((l) => makeDone(lead.headers, l.id)));
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    expect(await db.select().from(columns).where(and(eq(columns.isDone, true), isNull(columns.archivedAt)))).toHaveLength(1);
  });
});

describe.each([
  ["moving", (headers: Headers, id: string) => move(headers, id, { afterColumnId: null })],
  ["marking as Done", makeDone],
])("%s: rules both share", (_label, request) => {
  it("answers 409 for an archived list", async () => {
    const data = await setup();
    expect((await request(data.lead.headers, data.old.id)).status).toBe(409);
    expect(await allLists()).toEqual(unchanged(data));
  });

  it("answers 409 on a closed board, but 403 to someone who may not change it", async () => {
    const data = await setup({ closedAt: PAST });
    const member = await loginAs("member", { teamId: data.team.id });
    expect((await request(data.lead.headers, data.c.id)).status).toBe(409);
    expect((await request(member.headers, data.c.id)).status).toBe(403);
    expect(await allLists()).toEqual(unchanged(data));
    expect(await history()).toEqual([]);
  });

  it.each([
    ["admin", 200, 200],
    ["team_lead", 200, 403],
    ["member", 403, 403],
    ["front_desk", 403, 403],
  ] as const)("answers a %s with %i on their own team and %i on another", async (role, own, other) => {
    const { team, lead, c } = await setup();
    const otherBoard = await insertBoard((await insertTeam("Media")).id, lead.user.id);
    await insertColumn(otherBoard.id, "First", "a0");
    const foreign = await insertColumn(otherBoard.id, "Second", "a1");
    const { headers } = await loginAs(role, { teamId: team.id });
    expect((await request(headers, c.id)).status).toBe(own);
    expect((await request(headers, foreign.id)).status).toBe(other);
    expect(await history()).toHaveLength([own, other].filter((status) => status === 200).length);
  });

  it("is refused when the lead is demoted while the request is in flight", async () => {
    const data = await setup();
    const { response } = await db.transaction(async (tx) => {
      await tx.update(user).set({ role: "member" }).where(eq(user.id, data.lead.user.id));
      const pending = request(data.lead.headers, data.c.id);
      await waitForBlocked(1);
      return { response: pending };
    });
    expect((await response).status).toBe(403);
    expect(await allLists()).toEqual(unchanged(data));
  });

  it.each([
    ["no session", 401, UNKNOWN_ID, false],
    ["an id that is not a UUID", 422, "todo", true],
    ["an unknown id", 404, UNKNOWN_ID, true],
  ])("answers %s with %i", async (_case, status, id, signedIn) => {
    const { lead } = await setup();
    expect((await request(signedIn ? lead.headers : {}, id)).status).toBe(status);
  });
});
