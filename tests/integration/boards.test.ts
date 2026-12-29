import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { GET as GET_ONE } from "@/app/api/v1/boards/[id]/route";
import { GET, POST } from "@/app/api/v1/boards/route";
import { db } from "@/db/client";
import { activity, boards, boardStars, cards, columns, user } from "@/db/schema";
import { boardBackgrounds } from "@/lib/board-backgrounds";
import { roles } from "@/lib/roles";
import { insertTeam, waitForBlocked } from "./helpers/db";
import { call } from "./helpers/http";
import { createUser, loginAs } from "./helpers/users";

const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";

type Headers = Record<string, string>;

const create = (headers: Headers, body: unknown) => call(POST, { method: "POST", headers, body });
const list = (headers: Headers, query = "") => call(GET, { headers, path: `/api/v1/boards${query}` });
const read = (headers: Headers, id: string) => call(GET_ONE, { headers, params: { id } });

async function setup() {
  const admin = await loginAs("admin");
  const team = await insertTeam("Development");
  return { admin, team };
}

/** A board written straight to the database, without lists. */
async function insertBoard(teamId: string, createdBy: string, values: Partial<typeof boards.$inferInsert> = {}) {
  const [board] = await db.insert(boards).values({ name: "Website", ...values, teamId, createdBy }).returning();
  return board;
}

async function expectNothingStored() {
  expect(await db.select().from(boards)).toEqual([]);
  expect(await db.select().from(columns)).toEqual([]);
  expect(await db.select().from(activity)).toEqual([]);
}

describe("creating a board", () => {
  it("returns the board and adds the four default lists, with Done marked", async () => {
    const { admin, team } = await setup();
    const res = await create(admin.headers, { teamId: team.id, name: "Website", background: "teal" });
    expect(res.status).toBe(201);
    const { board } = res.body;
    expect(board).toEqual({
      id: expect.any(String),
      teamId: team.id,
      name: "Website",
      background: "teal",
      closedAt: null,
      starred: false,
    });

    const opened = await read(admin.headers, board.id);
    expect(opened.body.board).toEqual(board);
    expect(opened.body.cards).toEqual([]);
    expect(opened.body.columns).toEqual(
      ["To Do", "In Progress", "Review", "Done"].map((name) => ({
        id: expect.any(String),
        boardId: board.id,
        name,
        isDone: name === "Done",
        wipLimit: null,
        archivedAt: null,
      })),
    );
  });

  it("writes one activity row", async () => {
    const { admin, team } = await setup();
    const { body } = await create(admin.headers, { teamId: team.id, name: "Website" });
    expect(await db.select().from(activity)).toEqual([
      expect.objectContaining({
        boardId: body.board.id,
        cardId: null,
        actorId: admin.user.id,
        type: "board.created",
        data: { name: "Website" },
      }),
    ]);
  });

  it("allows two boards with one name", async () => {
    const { admin, team } = await setup();
    await create(admin.headers, { teamId: team.id, name: "Website" });
    expect((await create(admin.headers, { teamId: team.id, name: "Website" })).status).toBe(201);
  });

  it.each([
    ["admin", 201, 201],
    ["team_lead", 201, 403],
    ["member", 403, 403],
    ["front_desk", 403, 403],
  ] as const)("answers a %s with %i on their own team and %i on another", async (role, own, other) => {
    const team = await insertTeam("Development");
    const otherTeam = await insertTeam("Media");
    const actor = await loginAs(role, { teamId: team.id });
    expect((await create(actor.headers, { teamId: team.id, name: "Own" })).status).toBe(own);
    expect((await create(actor.headers, { teamId: otherTeam.id, name: "Other" })).status).toBe(other);

    const expected = [...(own === 201 ? ["Own"] : []), ...(other === 201 ? ["Other"] : [])];
    const stored = await db.select({ name: boards.name }).from(boards);
    expect(stored.map((b) => b.name).sort()).toEqual(expected.sort());
    expect(await db.select().from(activity)).toHaveLength(expected.length);
  });

  it("requires a session", async () => {
    const team = await insertTeam("Development");
    expect((await create({}, { teamId: team.id, name: "Website" })).status).toBe(401);
    await expectNothingStored();
  });

  it.each([
    ["moved to another team", (otherTeamId: string) => ({ teamId: otherTeamId })],
    ["demoted", () => ({ role: "member" as const })],
    ["deactivated", () => ({ active: false })],
  ])("is refused when the lead is %s while the request is in flight", async (_label, change) => {
    const team = await insertTeam("Development");
    const otherTeam = await insertTeam("Media");
    const lead = await loginAs("team_lead", { teamId: team.id });
    const request = await db.transaction(async (tx) => {
      await tx.update(user).set(change(otherTeam.id)).where(eq(user.id, lead.user.id));
      const response = create(lead.headers, { teamId: team.id, name: "Website" });
      await waitForBlocked(1);
      return { response };
    });
    expect((await request.response).status).toBe(403);
    await expectNothingStored();
  });
});

describe("board fields", () => {
  it.each([
    ["surrounding spaces, stored trimmed", "  Website  ", "Website"],
    ["60 characters", "a".repeat(60), "a".repeat(60)],
    ["Nepali text", "वेबसाइट", "वेबसाइट"],
  ])("accepts %s", async (_label, name, stored) => {
    const { admin, team } = await setup();
    const res = await create(admin.headers, { teamId: team.id, name });
    expect(res.status).toBe(201);
    expect(res.body.board.name).toBe(stored);
  });

  it.each(boardBackgrounds)("accepts the colour %s", async (background) => {
    const { admin, team } = await setup();
    const res = await create(admin.headers, { teamId: team.id, name: "Website", background });
    expect(res.body.board.background).toBe(background);
  });

  it("is green when no colour is sent", async () => {
    const { admin, team } = await setup();
    const res = await create(admin.headers, { teamId: team.id, name: "Website" });
    expect(res.body.board.background).toBe("green");
  });

  it.each([
    ["a missing name", "name", { name: undefined }],
    ["a null name", "name", { name: null }],
    ["a blank name", "name", { name: "   " }],
    ["61 characters", "name", { name: "a".repeat(61) }],
    ["a newline inside the name", "name", { name: "Web\nsite" }],
    ["punctuation only", "name", { name: "---" }],
    ["an unknown colour", "background", { background: "gold" }],
    ["a null colour", "background", { background: null }],
    ["a missing team", "teamId", { teamId: undefined }],
    ["a null team", "teamId", { teamId: null }],
    ["a team id that is not a UUID", "teamId", { teamId: "development" }],
    ["an unknown team", "teamId", { teamId: UNKNOWN_ID }],
  ])("rejects %s with 422", async (_label, path, change) => {
    const { admin, team } = await setup();
    const res = await create(admin.headers, { teamId: team.id, name: "Website", ...change });
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toEqual([{ path, message: expect.any(String) }]);
    await expectNothingStored();
  });
});

describe("listing boards", () => {
  it.each(roles)("shows a %s the boards of every team, by name without regard to case", async (role) => {
    const team = await insertTeam("Development");
    const otherTeam = await insertTeam("Media");
    const owner = await createUser({ role: "admin" });
    await insertBoard(team.id, owner.id, { name: "banana" });
    await insertBoard(otherTeam.id, owner.id, { name: "Cherry" });
    await insertBoard(team.id, owner.id, { name: "Apple" });
    const viewer = await loginAs(role, { teamId: team.id });
    const res = await list(viewer.headers);
    expect(res.status).toBe(200);
    expect(res.body.boards.map((b: { name: string }) => b.name)).toEqual(["Apple", "banana", "Cherry"]);
  });

  it("leaves closed boards out unless asked", async () => {
    const { admin, team } = await setup();
    const open = await insertBoard(team.id, admin.user.id, { name: "Open" });
    const closed = await insertBoard(team.id, admin.user.id, { name: "Closed", closedAt: new Date() });
    const ids = async (query?: string) =>
      (await list(admin.headers, query)).body.boards.map((b: { id: string }) => b.id);
    expect(await ids()).toEqual([open.id]);
    expect(await ids("?includeClosed=false")).toEqual([open.id]);
    expect(await ids("?includeClosed=true")).toEqual([closed.id, open.id]);
  });

  it("rejects an includeClosed value other than true or false", async () => {
    const { admin } = await setup();
    expect((await list(admin.headers, "?includeClosed=yes")).status).toBe(422);
  });

  it("requires a session", async () => {
    expect((await list({})).status).toBe(401);
  });

  it("marks a board as starred only for the person who starred it", async () => {
    const { admin, team } = await setup();
    const board = await insertBoard(team.id, admin.user.id);
    const other = await loginAs("member", { teamId: team.id });
    await db.insert(boardStars).values({ userId: other.user.id, boardId: board.id });

    expect((await list(other.headers)).body.boards).toMatchObject([{ id: board.id, starred: true }]);
    expect((await list(admin.headers)).body.boards).toMatchObject([{ id: board.id, starred: false }]);
    expect((await read(other.headers, board.id)).body.board.starred).toBe(true);
    expect((await read(admin.headers, board.id)).body.board.starred).toBe(false);
  });
});

describe("opening a board", () => {
  it("returns active lists and cards in order, and leaves archived ones out", async () => {
    const { admin, team } = await setup();
    const board = await insertBoard(team.id, admin.user.id);
    const archivedAt = new Date();
    const [second, first, archivedList] = await db
      .insert(columns)
      .values([
        { boardId: board.id, name: "Second", position: "a1" },
        { boardId: board.id, name: "First", position: "a0" },
        { boardId: board.id, name: "Archived", position: "a2", archivedAt },
      ])
      .returning();
    const card = { boardId: board.id, createdBy: admin.user.id };
    await db.insert(cards).values([
      { ...card, columnId: second.id, title: "C", position: "a0" },
      { ...card, columnId: first.id, title: "B", position: "a1" },
      { ...card, columnId: first.id, title: "A", position: "Zz" },
      { ...card, columnId: first.id, title: "Archived", position: "a2", archivedAt },
      { ...card, columnId: archivedList.id, title: "In an archived list", position: "a0", archivedAt },
    ]);

    const { body } = await read(admin.headers, board.id);
    expect(body.columns.map((c: { name: string }) => c.name)).toEqual(["First", "Second"]);
    expect(body.cards.map((c: { title: string }) => c.title)).toEqual(["A", "B", "C"]);
    expect(body.cards[0]).toEqual({
      id: expect.any(String),
      boardId: board.id,
      columnId: first.id,
      projectId: null,
      title: "A",
      version: 1,
      createdBy: admin.user.id,
      completedAt: null,
      archivedAt: null,
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
    });
  });

  it("leaves out the lists and cards of other boards", async () => {
    const { admin, team } = await setup();
    const board = await insertBoard(team.id, admin.user.id);
    await create(admin.headers, { teamId: team.id, name: "Other" });
    expect((await read(admin.headers, board.id)).body.columns).toEqual([]);
  });

  it.each(roles)("lets a %s open a closed board of another team", async (role) => {
    const team = await insertTeam("Development");
    const otherTeam = await insertTeam("Media");
    const viewer = await loginAs(role, { teamId: team.id });
    const board = await insertBoard(otherTeam.id, viewer.user.id, { closedAt: new Date() });
    const res = await read(viewer.headers, board.id);
    expect(res.status).toBe(200);
    expect(res.body.board.closedAt).toEqual(expect.any(String));
  });

  it.each([
    ["no session", 401, UNKNOWN_ID, false],
    ["an id that is not a UUID", 422, "website", true],
    ["an unknown id", 404, UNKNOWN_ID, true],
  ])("answers %s with %i", async (_label, status, id, signedIn) => {
    const { admin } = await setup();
    expect((await read(signedIn ? admin.headers : {}, id)).status).toBe(status);
  });
});
