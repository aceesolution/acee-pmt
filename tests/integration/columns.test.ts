import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/v1/boards/[id]/columns/route";
import { GET } from "@/app/api/v1/boards/[id]/route";
import { PATCH } from "@/app/api/v1/columns/[id]/route";
import { db } from "@/db/client";
import { activity, boards, cards, columns, user } from "@/db/schema";
import { insertBoard, insertColumn, insertTeam, waitForBlocked } from "./helpers/db";
import { call } from "./helpers/http";
import { loginAs } from "./helpers/users";

const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";
const PAST = new Date("2026-01-02T03:04:05.000Z");

type Headers = Record<string, string>;

const create = (headers: Headers, id: string, body: unknown) =>
  call(POST, { method: "POST", headers, params: { id }, body });
const update = (headers: Headers, id: string, body: unknown) =>
  call(PATCH, { method: "PATCH", headers, params: { id }, body });

/** A board with the active lists To Do and Done, and the archived list Old between them. */
async function setup(values?: Partial<typeof boards.$inferInsert>) {
  const team = await insertTeam("Development");
  const lead = await loginAs("team_lead", { teamId: team.id });
  const board = await insertBoard(team.id, lead.user.id, values);
  const todo = await insertColumn(board.id, "To Do", "a0");
  const old = await insertColumn(board.id, "Old", "a1", { archivedAt: PAST });
  const done = await insertColumn(board.id, "Done", "a2", { isDone: true });
  return { team, lead, board, todo, old, done };
}

const addCard = (list: typeof columns.$inferSelect, createdBy: string, archivedAt: Date | null = null) =>
  db.insert(cards).values({ boardId: list.boardId, columnId: list.id, title: "Card", position: "a0", createdBy, archivedAt });

const stored = async (id: string) => (await db.select().from(columns).where(eq(columns.id, id)))[0];
const allLists = () => db.select().from(columns).orderBy(columns.position);
const history = () => db.select({ type: activity.type, data: activity.data }).from(activity).orderBy(activity.createdAt);
const shownNames = async (headers: Headers, id: string) =>
  (await call(GET, { headers, params: { id } })).body.columns.map((c: { name: string }) => c.name);

describe("creating a list", () => {
  it("adds it at the end and returns it", async () => {
    const { lead, board } = await setup();
    const res = await create(lead.headers, board.id, { name: "  Testing  " });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      column: { id: expect.any(String), boardId: board.id, name: "Testing", isDone: false, wipLimit: null, archivedAt: null },
    });
    expect(await shownNames(lead.headers, board.id)).toEqual(["To Do", "Done", "Testing"]);
    expect(await db.select().from(activity)).toEqual([
      expect.objectContaining({
        boardId: board.id,
        cardId: null,
        actorId: lead.user.id,
        type: "column.created",
        data: { columnId: res.body.column.id, name: "Testing" },
      }),
    ]);
  });

  it("works on a board without lists, and accepts 60 characters and a name that is taken", async () => {
    const { lead, team } = await setup();
    const empty = await insertBoard(team.id, lead.user.id);
    const name = "a".repeat(60);
    expect((await create(lead.headers, empty.id, { name })).status).toBe(201);
    expect((await create(lead.headers, empty.id, { name })).status).toBe(201);
    expect(await shownNames(lead.headers, empty.id)).toEqual([name, name]);
  });

  it("gives two lists created at once different places", async () => {
    const { lead, board } = await setup();
    const results = await Promise.all(["A", "B"].map((name) => create(lead.headers, board.id, { name })));
    expect(results.map((r) => r.status)).toEqual([201, 201]);
    expect(new Set((await allLists()).map((c) => c.position)).size).toBe(5);
  });

  it("renumbers the lists when the keys have grown too long", async () => {
    const { lead, board, done } = await setup();
    // After a key of only z's comes a longer one.
    await db.update(columns).set({ position: "z".repeat(60) }).where(eq(columns.id, done.id));
    await create(lead.headers, board.id, { name: "Testing" });
    expect(await shownNames(lead.headers, board.id)).toEqual(["To Do", "Done", "Testing"]);
    expect((await stored(done.id)).position.length).toBeLessThan(5);
  });
});

describe("changing a list", () => {
  it("renames it and sets its limit", async () => {
    const { lead, board, todo } = await setup();
    const res = await update(lead.headers, todo.id, { name: "  Next  ", wipLimit: 5 });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      column: { id: todo.id, boardId: board.id, name: "Next", isDone: false, wipLimit: 5, archivedAt: null },
    });
    expect(await stored(todo.id)).toMatchObject({ name: "Next", wipLimit: 5, position: todo.position });
    expect(await history()).toEqual([
      { type: "column.renamed", data: { columnId: todo.id, from: "To Do", to: "Next" } },
      { type: "column.limit_changed", data: { columnId: todo.id, name: "Next", from: null, to: 5 } },
    ]);
  });

  it.each([1, 999, null])("accepts the limit %s", async (wipLimit) => {
    const { lead, todo } = await setup();
    await db.update(columns).set({ wipLimit: 7 }).where(eq(columns.id, todo.id));
    expect((await update(lead.headers, todo.id, { wipLimit })).body.column.wipLimit).toBe(wipLimit);
  });

  it("writes nothing when nothing changes", async () => {
    const { lead, todo, old } = await setup();
    expect((await update(lead.headers, todo.id, { name: "To Do", wipLimit: null, archived: false })).status).toBe(200);
    expect((await update(lead.headers, old.id, { archived: true })).body.column.archivedAt).toBe(PAST.toISOString());
    expect(await stored(todo.id)).toEqual(todo);
    expect(await stored(old.id)).toEqual(old);
    expect(await history()).toEqual([]);
  });

  it.each([
    ["an empty body", "", {}],
    ["only unknown fields", "", { isDone: true }],
    ["a null name", "name", { name: null }],
    ["a limit of 0", "wipLimit", { wipLimit: 0 }],
    ["a limit of 1000", "wipLimit", { wipLimit: 1000 }],
    ["a limit of 1.5", "wipLimit", { wipLimit: 1.5 }],
    ["a limit that is text", "wipLimit", { wipLimit: "5" }],
    ["an archived value that is text", "archived", { archived: "true" }],
    ["a null archived value", "archived", { archived: null }],
  ])("rejects %s with 422", async (_label, path, body) => {
    const { lead, todo } = await setup();
    const res = await update(lead.headers, todo.id, body);
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toEqual([{ path, message: expect.any(String) }]);
    expect(await stored(todo.id)).toEqual(todo);
  });
});

describe("archiving and restoring a list", () => {
  it("archives a list that has only archived cards", async () => {
    const { lead, board, todo } = await setup();
    await addCard(todo, lead.user.id, PAST);
    const res = await update(lead.headers, todo.id, { archived: true });
    expect(res.status).toBe(200);
    expect(res.body.column.archivedAt).toEqual(expect.any(String));
    expect(await shownNames(lead.headers, board.id)).toEqual(["Done"]);
    expect(await history()).toEqual([{ type: "column.archived", data: { columnId: todo.id, name: "To Do" } }]);
  });

  it("restores it at the end", async () => {
    const { lead, board, old } = await setup();
    const res = await update(lead.headers, old.id, { archived: false });
    expect(res.body.column).toMatchObject({ id: old.id, archivedAt: null });
    expect(await shownNames(lead.headers, board.id)).toEqual(["To Do", "Done", "Old"]);
    expect(await history()).toEqual([{ type: "column.restored", data: { columnId: old.id, name: "Old" } }]);
  });

  it("refuses a list with an active card, and leaves out the other changes too", async () => {
    const { lead, todo } = await setup();
    await addCard(todo, lead.user.id);
    const res = await update(lead.headers, todo.id, { name: "New", archived: true });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: "CONFLICT", message: expect.stringContaining("cards") });
    expect(await stored(todo.id)).toEqual(todo);
    expect(await history()).toEqual([]);
  });

  it("refuses the Done list", async () => {
    const { lead, done } = await setup();
    const res = await update(lead.headers, done.id, { archived: true });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toContain("Done");
    expect(await stored(done.id)).toEqual(done);
  });
});

type Setup = Awaited<ReturnType<typeof setup>>;

describe.each([
  ["creating", 201, (headers: Headers, { board }: Setup, body: unknown) => create(headers, board.id, body), create],
  ["changing", 200, (headers: Headers, { todo }: Setup, body: unknown) => update(headers, todo.id, body), update],
] as const)("%s a list: rules both share", (_label, ok, request, requestById) => {
  const body = { name: "New" };

  it.each([["a blank name", "   "], ["61 characters", "a".repeat(61)], ["two lines", "a\nb"]])(
    "rejects %s with 422",
    async (_case, name) => {
      const data = await setup();
      const res = await request(data.lead.headers, data, { name });
      expect(res.status).toBe(422);
      expect(res.body.error.details.issues).toEqual([{ path: "name", message: expect.any(String) }]);
      expect(await allLists()).toEqual([data.todo, data.old, data.done]);
    },
  );

  it.each([
    ["admin", true, true],
    ["team_lead", true, false],
    ["member", false, false],
    ["front_desk", false, false],
  ] as const)("asks a %s for the right team", async (role, own, other) => {
    const data = await setup();
    const media = await insertTeam("Media");
    for (const [teamId, allowed] of [[data.team.id, own], [media.id, other]] as const) {
      const before = (await history()).length;
      const { headers } = await loginAs(role, { teamId });
      expect((await request(headers, data, { name: `By ${teamId}` })).status).toBe(allowed ? ok : 403);
      expect(await history()).toHaveLength(before + (allowed ? 1 : 0));
    }
  });

  it("answers 409 on a closed board, but 403 to someone who may not change it", async () => {
    const data = await setup({ closedAt: PAST });
    const member = await loginAs("member", { teamId: data.team.id });
    expect((await request(data.lead.headers, data, body)).status).toBe(409);
    expect((await request(member.headers, data, body)).status).toBe(403);
    expect(await allLists()).toEqual([data.todo, data.old, data.done]);
    expect(await history()).toEqual([]);
  });

  it("is refused when the lead is demoted while the request is in flight", async () => {
    const data = await setup();
    const { response } = await db.transaction(async (tx) => {
      await tx.update(user).set({ role: "member" }).where(eq(user.id, data.lead.user.id));
      const pending = request(data.lead.headers, data, body);
      await waitForBlocked(1);
      return { response: pending };
    });
    expect((await response).status).toBe(403);
    expect(await allLists()).toEqual([data.todo, data.old, data.done]);
  });

  it.each([
    ["no session", 401, UNKNOWN_ID, false],
    ["an id that is not a UUID", 422, "todo", true],
    ["an unknown id", 404, UNKNOWN_ID, true],
  ])("answers %s with %i", async (_case, status, id, signedIn) => {
    const { lead } = await setup();
    expect((await requestById(signedIn ? lead.headers : {}, id, body)).status).toBe(status);
  });
});
