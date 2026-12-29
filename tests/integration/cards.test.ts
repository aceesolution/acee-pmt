import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { GET as GET_BOARD } from "@/app/api/v1/boards/[id]/route";
import { GET, PATCH } from "@/app/api/v1/cards/[id]/route";
import { POST } from "@/app/api/v1/columns/[id]/cards/route";
import { db } from "@/db/client";
import { activity, boards, cards, projects, user } from "@/db/schema";
import { insertBoard, insertCard, insertColumn, insertProject, insertTeam, waitForBlocked } from "./helpers/db";
import { call } from "./helpers/http";
import { loginAs } from "./helpers/users";

const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";
const PAST = new Date("2026-01-02T03:04:05.000Z");

type Headers = Record<string, string>;

const create = (headers: Headers, columnId: string, body: unknown) =>
  call(POST, { method: "POST", headers, params: { id: columnId }, body });
const read = (headers: Headers, id: string) => call(GET, { headers, params: { id } });
const update = (headers: Headers, id: string, body: unknown) =>
  call(PATCH, { method: "PATCH", headers, params: { id }, body });

/** A board of the member's team with the lists To Do and Done, and one card in To Do. */
async function setup(values?: Partial<typeof boards.$inferInsert>) {
  const team = await insertTeam("Development");
  const member = await loginAs("member", { teamId: team.id });
  const board = await insertBoard(team.id, member.user.id, values);
  const todo = await insertColumn(board.id, "To Do", "a0");
  const done = await insertColumn(board.id, "Done", "a1", { isDone: true });
  const card = await insertCard(todo, member.user.id);
  return { team, member, board, todo, done, card };
}

const allCards = () => db.select().from(cards).orderBy(cards.position);
const history = () => db.select({ type: activity.type, data: activity.data }).from(activity).orderBy(activity.createdAt);
const issuePaths = (res: { body: { error: { details: { issues: { path: string }[] } } } }) =>
  res.body.error.details.issues.map((issue) => issue.path);

const BAD_TITLES: [string, unknown][] = [
  ["empty", ""],
  ["only spaces", "   "],
  ["201 characters", "a".repeat(201)],
  ["two lines", "a\nb"],
  ["no letter or number", "!!!"],
  ["not text", 5],
  ["cut inside an emoji", "Fix login \ud83d"],
];

describe("creating a card", () => {
  it("adds it at the bottom of the list and records it", async () => {
    const { member, board, todo, card } = await setup();
    const project = await insertProject(board.teamId);
    const res = await create(member.headers, todo.id, { title: "  Add search  ", projectId: project.id });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      card: {
        id: expect.any(String),
        boardId: board.id,
        columnId: todo.id,
        projectId: project.id,
        title: "Add search",
        version: 1,
        createdBy: member.user.id,
        completedAt: null,
        archivedAt: null,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      },
    });
    const shown = await call(GET_BOARD, { headers: member.headers, params: { id: board.id } });
    expect(shown.body.cards.map((c: { id: string }) => c.id)).toEqual([card.id, res.body.card.id]);
    expect(await db.select().from(activity)).toEqual([
      expect.objectContaining({
        boardId: board.id,
        cardId: res.body.card.id,
        actorId: member.user.id,
        type: "card.created",
        data: { title: "Add search", columnId: todo.id, column: "To Do" },
      }),
    ]);
  });

  it("completes a card created in the Done list", async () => {
    const { member, done } = await setup();
    const res = await create(member.headers, done.id, { title: "😀".padEnd(200, "a") });
    expect(res.status).toBe(201);
    expect(res.body.card).toMatchObject({ completedAt: expect.any(String), projectId: null });
  });

  it("keeps the order when the keys have grown too long", async () => {
    const { member, todo, card } = await setup();
    await db.update(cards).set({ position: `a0${"z".repeat(49)}` });
    const res = await create(member.headers, todo.id, { title: "Second" });
    expect(res.status).toBe(201);
    const stored = await allCards();
    expect(stored.map((c) => c.id)).toEqual([card.id, res.body.card.id]);
    expect(stored[0].version).toBe(1);
  });

  it("gives two cards created at once different places", async () => {
    const { member, todo } = await setup();
    const results = await Promise.all(["A", "B"].map((title) => create(member.headers, todo.id, { title })));
    expect(results.map((r) => r.status)).toEqual([201, 201]);
    expect(new Set((await allCards()).map((c) => c.position)).size).toBe(3);
  });

  it("answers 409 for an archived list", async () => {
    const { member, board } = await setup();
    const old = await insertColumn(board.id, "Old", "a2", { archivedAt: PAST });
    expect((await create(member.headers, old.id, { title: "Late" })).status).toBe(409);
    expect(await allCards()).toHaveLength(1);
  });
});

describe("editing a card", () => {
  it("changes title and project, adds one to the version and records both", async () => {
    const { member, board, card } = await setup();
    const project = await insertProject(board.teamId);
    const res = await update(member.headers, card.id, { version: 1, title: "Fix sign-in", projectId: project.id });
    expect(res.status).toBe(200);
    expect(res.body).toEqual((await read(member.headers, card.id)).body);
    expect(res.body.card).toMatchObject({ title: "Fix sign-in", projectId: project.id, version: 2 });
    expect(await history()).toEqual([
      { type: "card.renamed", data: { from: "Fix login", to: "Fix sign-in" } },
      { type: "card.project_changed", data: { from: null, to: project.id } },
    ]);

    const cleared = await update(member.headers, card.id, { version: 2, projectId: null });
    expect(cleared.body.card).toMatchObject({ projectId: null, version: 3 });
  });

  it("writes nothing when nothing changes, also when the project was archived since", async () => {
    const { member, board, todo } = await setup();
    const project = await insertProject(board.teamId, { archivedAt: PAST });
    const card = await insertCard(todo, member.user.id, { position: "a1", projectId: project.id });
    const before = await allCards();
    const res = await update(member.headers, card.id, { version: 1, title: card.title, projectId: project.id });
    expect(res.status).toBe(200);
    expect(await allCards()).toEqual(before);
    expect(await history()).toEqual([]);
  });

  it("answers a stale version with 409 and the current card, before it checks the project", async () => {
    const { member, card } = await setup();
    await update(member.headers, card.id, { version: 1, title: "Newer" });
    const current = (await read(member.headers, card.id)).body.card;
    const res = await update(member.headers, card.id, { version: 1, projectId: UNKNOWN_ID });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: "CONFLICT", details: { card: current } });
    expect(await history()).toHaveLength(1);
  });

  it("accepts one of two edits made at once", async () => {
    const { member, card } = await setup();
    const results = await Promise.all(["A", "B"].map((title) => update(member.headers, card.id, { version: 1, title })));
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await allCards())[0].version).toBe(2);
  });

  it("answers 409 for an archived card, which can still be read", async () => {
    const { member, todo } = await setup();
    const old = await insertCard(todo, member.user.id, { position: "a1", archivedAt: PAST });
    expect((await update(member.headers, old.id, { version: 1, title: "New" })).status).toBe(409);
    const res = await read(member.headers, old.id);
    expect(res.status).toBe(200);
    expect(res.body.card).toMatchObject({ title: "Fix login", archivedAt: PAST.toISOString() });
  });

  it.each([
    ["no version", { title: "New" }, "version"],
    ["version 0", { version: 0, title: "New" }, "version"],
    ["a version that is text", { version: "1", title: "New" }, "version"],
    ["nothing to change", { version: 1 }, ""],
  ])("rejects %s with 422", async (_label, body, path) => {
    const { member, card } = await setup();
    const res = await update(member.headers, card.id, body);
    expect(res.status).toBe(422);
    expect(issuePaths(res)).toEqual([path]);
  });
});

describe("reading a card", () => {
  it.each(["admin", "team_lead", "member", "front_desk"] as const)("lets a %s read any team's card", async (role) => {
    const { card } = await setup();
    const { headers } = await loginAs(role, { teamId: (await insertTeam("Media")).id });
    expect((await read(headers, card.id)).body.card.id).toBe(card.id);
  });
});

type Data = Awaited<ReturnType<typeof setup>>;
describe.each([
  [
    "creating",
    201,
    { front_desk: [201, 201], member: [201, 403], team_lead: [201, 403], admin: [201, 201] },
    (headers: Headers, { todo }: Pick<Data, "todo">, fields = {}) => create(headers, todo.id, { title: "New", ...fields }),
  ],
  [
    "editing",
    200,
    { front_desk: [403, 403], member: [200, 403], team_lead: [200, 403], admin: [200, 200] },
    (headers: Headers, { card }: Pick<Data, "card">, fields = {}) =>
      update(headers, card.id, { version: 1, title: "New", ...fields }),
  ],
] as const)("%s: rules both share", (_label, ok, byRole, request) => {
  it.each(BAD_TITLES)("rejects a title that is %s with 422", async (_case, title) => {
    const data = await setup();
    const res = await request(data.member.headers, data, { title });
    expect(res.status).toBe(422);
    expect(issuePaths(res)).toEqual(["title"]);
  });

  it("accepts an active project of another team, not an unknown or archived one", async () => {
    const data = await setup();
    const media = await insertTeam("Media");
    const active = await insertProject(media.id);
    const archived = await insertProject(media.id, { archivedAt: PAST });
    for (const projectId of [UNKNOWN_ID, archived.id, "shop"]) {
      const res = await request(data.member.headers, data, { projectId });
      expect(res.status).toBe(422);
      expect(issuePaths(res)).toEqual(["projectId"]);
    }
    expect(await allCards()).toEqual([data.card]);
    expect(await history()).toEqual([]);
    expect((await request(data.member.headers, data, { projectId: active.id })).status).toBe(ok);
  });

  it("is refused when the project is archived while the request is in flight", async () => {
    const data = await setup();
    const project = await insertProject(data.team.id);
    const { response } = await db.transaction(async (tx) => {
      await tx.update(projects).set({ archivedAt: PAST }).where(eq(projects.id, project.id));
      const pending = request(data.member.headers, data, { projectId: project.id });
      await waitForBlocked(1);
      return { response: pending };
    });
    expect((await response).status).toBe(422);
    expect(await allCards()).toEqual([data.card]);
  });

  it("answers 409 on a closed board, but 403 to someone who may not change it", async () => {
    const data = await setup({ closedAt: PAST });
    const outsider = await loginAs("member", { teamId: (await insertTeam("Media")).id });
    expect((await request(data.member.headers, data)).status).toBe(409);
    expect((await request(outsider.headers, data)).status).toBe(403);
    expect(await allCards()).toEqual([data.card]);
    expect(await history()).toEqual([]);
  });

  it.each(["admin", "team_lead", "member", "front_desk"] as const)("allows a %s what the role may do", async (role) => {
    const data = await setup();
    const otherBoard = await insertBoard((await insertTeam("Media")).id, data.member.user.id);
    const todo = await insertColumn(otherBoard.id, "To Do", "a0");
    const card = await insertCard(todo, data.member.user.id);
    const { headers } = await loginAs(role, { teamId: data.team.id });
    const statuses = [(await request(headers, data)).status, (await request(headers, { todo, card })).status];
    expect(statuses).toEqual(byRole[role]);
    expect(await history()).toHaveLength(statuses.filter((status) => status === ok).length);
  });

  it("is refused when the member changes team while the request is in flight", async () => {
    const data = await setup();
    const media = await insertTeam("Media");
    const { response } = await db.transaction(async (tx) => {
      await tx.update(user).set({ teamId: media.id }).where(eq(user.id, data.member.user.id));
      const pending = request(data.member.headers, data);
      await waitForBlocked(1);
      return { response: pending };
    });
    expect((await response).status).toBe(403);
    expect(await allCards()).toEqual([data.card]);
  });
});

describe.each([
  ["creating", (headers: Headers, id: string) => create(headers, id, { title: "New" })],
  ["editing", (headers: Headers, id: string) => update(headers, id, { version: 1, title: "New" })],
  ["reading", read],
])("%s: the id and the session", (_label, request) => {
  it.each([
    ["no session", 401, UNKNOWN_ID, false],
    ["an id that is not a UUID", 422, "todo", true],
    ["an unknown id", 404, UNKNOWN_ID, true],
  ])("answers %s with %i", async (_case, status, id, signedIn) => {
    const { headers } = await loginAs("admin");
    expect((await request(signedIn ? headers : {}, id)).status).toBe(status);
  });
});
