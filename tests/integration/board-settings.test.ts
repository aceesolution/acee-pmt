import { countDistinct, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { GET, PATCH } from "@/app/api/v1/boards/[id]/route";
import { DELETE, PUT } from "@/app/api/v1/boards/[id]/star/route";
import { db } from "@/db/client";
import { activity, boards, boardStars, user } from "@/db/schema";
import { boardBackgrounds } from "@/lib/board-backgrounds";
import { roles } from "@/lib/roles";
import { insertBoard, insertTeam, waitForBlocked } from "./helpers/db";
import { call } from "./helpers/http";
import { loginAs } from "./helpers/users";

const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";
const CLOSED_AT = new Date("2026-01-02T03:04:05.000Z");

type Headers = Record<string, string>;

const update = (headers: Headers, id: string, body: unknown) =>
  call(PATCH, { method: "PATCH", headers, params: { id }, body });
const star = (headers: Headers, id: string) => call(PUT, { method: "PUT", headers, params: { id } });
const unstar = (headers: Headers, id: string) => call(DELETE, { method: "DELETE", headers, params: { id } });

async function setup(values?: Partial<typeof boards.$inferInsert>) {
  const team = await insertTeam("Development");
  const lead = await loginAs("team_lead", { teamId: team.id });
  const board = await insertBoard(team.id, lead.user.id, values);
  return { team, lead, board };
}

const stored = async (id: string) => (await db.select().from(boards).where(eq(boards.id, id)))[0];
const history = () => db.select({ type: activity.type, data: activity.data }).from(activity).orderBy(activity.createdAt);

describe("changing a board", () => {
  it("renames it and returns the board", async () => {
    const { lead, board, team } = await setup();
    await star(lead.headers, board.id);
    const res = await update(lead.headers, board.id, { name: "  Shop  " });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      board: { id: board.id, teamId: team.id, name: "Shop", background: "green", closedAt: null, starred: true },
    });
    expect((await stored(board.id)).name).toBe("Shop");
    expect(await db.select().from(activity)).toEqual([
      expect.objectContaining({
        boardId: board.id,
        cardId: null,
        actorId: lead.user.id,
        type: "board.renamed",
        data: { from: "Website", to: "Shop" },
      }),
    ]);
  });

  it("changes the colour", async () => {
    const { lead, board } = await setup();
    const res = await update(lead.headers, board.id, { background: "purple" });
    expect(res.body.board).toMatchObject({ name: "Website", background: "purple" });
    expect(await history()).toEqual([{ type: "board.background_changed", data: { from: "green", to: "purple" } }]);
  });

  it("closes and reopens it", async () => {
    const { lead, board } = await setup();
    const closed = await update(lead.headers, board.id, { closed: true });
    expect(closed.body.board.closedAt).toEqual(expect.any(String));
    const reopened = await update(lead.headers, board.id, { closed: false });
    expect(reopened.body.board.closedAt).toBeNull();
    expect((await history()).map((a) => a.type)).toEqual(["board.closed", "board.reopened"]);
  });

  it("keeps the order of several changes in one request", async () => {
    const { lead, board } = await setup();
    await update(lead.headers, board.id, { name: "Shop", background: "red", closed: true });
    expect((await history()).map((a) => a.type)).toEqual(["board.renamed", "board.background_changed", "board.closed"]);
    // Equal times would come back in any order. Counted by the database, because a Date drops microseconds.
    expect(await db.select({ times: countDistinct(activity.createdAt) }).from(activity)).toEqual([{ times: 3 }]);
  });

  it("writes nothing when nothing changes", async () => {
    const { lead, board } = await setup();
    const res = await update(lead.headers, board.id, { name: "Website", background: "green", closed: false });
    expect(res.status).toBe(200);
    expect(await stored(board.id)).toEqual(board);
    expect(await history()).toEqual([]);
  });

  it.each([
    ["an empty body", "", {}],
    ["only unknown fields", "", { teamId: UNKNOWN_ID }],
    ["a null name", "name", { name: null }],
    ["a blank name", "name", { name: "   " }],
    ["61 characters", "name", { name: "a".repeat(61) }],
    ["an unknown colour", "background", { background: "gold" }],
    ["a null colour", "background", { background: null }],
    ["a closed value that is text", "closed", { closed: "true" }],
    ["a null closed value", "closed", { closed: null }],
  ])("rejects %s with 422", async (_label, path, body) => {
    const { lead, board } = await setup();
    const res = await update(lead.headers, board.id, body);
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toEqual([{ path, message: expect.any(String) }]);
    expect(await stored(board.id)).toEqual(board);
  });

  it("accepts a name of 60 characters and every colour", async () => {
    const { lead, board } = await setup();
    expect((await update(lead.headers, board.id, { name: "a".repeat(60) })).status).toBe(200);
    for (const background of boardBackgrounds) {
      expect((await update(lead.headers, board.id, { background })).body.board.background).toBe(background);
    }
  });

  it.each([
    ["admin", 200, 200],
    ["team_lead", 200, 403],
    ["member", 403, 403],
    ["front_desk", 403, 403],
  ] as const)("answers a %s with %i on their own team and %i on another", async (role, own, other) => {
    const { team, lead, board } = await setup();
    const otherBoard = await insertBoard((await insertTeam("Media")).id, lead.user.id);
    const actor = await loginAs(role, { teamId: team.id });
    expect((await update(actor.headers, board.id, { name: "New" })).status).toBe(own);
    expect((await update(actor.headers, otherBoard.id, { name: "New" })).status).toBe(other);
    expect((await stored(board.id)).name).toBe(own === 200 ? "New" : "Website");
    expect((await stored(otherBoard.id)).name).toBe(other === 200 ? "New" : "Website");
    expect(await history()).toHaveLength([own, other].filter((status) => status === 200).length);
  });

  it("is refused when the lead is demoted while the request is in flight", async () => {
    const { lead, board } = await setup();
    const request = await db.transaction(async (tx) => {
      await tx.update(user).set({ role: "member" }).where(eq(user.id, lead.user.id));
      const response = update(lead.headers, board.id, { name: "New" });
      await waitForBlocked(1);
      return { response };
    });
    expect((await request.response).status).toBe(403);
    expect(await stored(board.id)).toEqual(board);
    expect(await history()).toEqual([]);
  });
});

describe("changing a closed board", () => {
  it.each([
    ["a new name", { name: "New" }],
    ["a new colour", { background: "red" }],
    ["a new name with closed: true", { name: "New", closed: true }],
  ])("answers %s with 409", async (_label, body) => {
    const { lead, board } = await setup({ closedAt: CLOSED_AT });
    const res = await update(lead.headers, board.id, body);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("CONFLICT");
    expect(await stored(board.id)).toEqual(board);
    expect(await history()).toEqual([]);
  });

  it("answers someone who may not change it with 403, not 409", async () => {
    const { team, board } = await setup({ closedAt: CLOSED_AT });
    const member = await loginAs("member", { teamId: team.id });
    expect((await update(member.headers, board.id, { name: "New" })).status).toBe(403);
  });

  it("keeps the first date when it is closed again", async () => {
    const { lead, board } = await setup({ closedAt: CLOSED_AT });
    const res = await update(lead.headers, board.id, { closed: true });
    expect(res.status).toBe(200);
    expect(res.body.board.closedAt).toBe(CLOSED_AT.toISOString());
    expect(await history()).toEqual([]);
  });

  it("can be renamed and reopened in one request", async () => {
    const { lead, board } = await setup({ closedAt: CLOSED_AT });
    const res = await update(lead.headers, board.id, { name: "New", closed: false });
    expect(res.body.board).toMatchObject({ name: "New", closedAt: null });
    expect((await history()).map((a) => a.type)).toEqual(["board.renamed", "board.reopened"]);
  });
});

describe("starring a board", () => {
  it.each(roles)("lets a %s star and unstar a closed board of another team, also twice", async (role) => {
    const { board } = await setup({ closedAt: CLOSED_AT });
    const viewer = await loginAs(role, { teamId: (await insertTeam("Media")).id });
    const starred = async () => (await call(GET, { headers: viewer.headers, params: { id: board.id } })).body.board.starred;
    for (const [change, expected] of [[star, true], [star, true], [unstar, false], [unstar, false]] as const) {
      expect((await change(viewer.headers, board.id)).status).toBe(204);
      expect(await starred()).toBe(expected);
    }
    expect(await history()).toEqual([]);
  });

  it("removes only your own star", async () => {
    const { lead, board, team } = await setup();
    const other = await loginAs("member", { teamId: team.id });
    await star(lead.headers, board.id);
    await star(other.headers, board.id);
    await unstar(lead.headers, board.id);
    expect(await db.select().from(boardStars)).toEqual([{ boardId: board.id, userId: other.user.id }]);
  });

  it.each([["star", star], ["unstar", unstar]])(
    "refuses to %s when the person is deactivated while the request is in flight",
    async (_label, change) => {
      const { lead, board } = await setup();
      const request = await db.transaction(async (tx) => {
        await tx.update(user).set({ active: false }).where(eq(user.id, lead.user.id));
        const response = change(lead.headers, board.id);
        await waitForBlocked(1);
        return { response };
      });
      expect((await request.response).status).toBe(403);
    },
  );
});

describe.each([
  ["change", (headers: Headers, id: string) => update(headers, id, { name: "New" })],
  ["star", star],
  ["unstar", unstar],
])("%s: requests that cannot reach a board", (_label, request) => {
  it.each([
    ["no session", 401, UNKNOWN_ID, false],
    ["an id that is not a UUID", 422, "website", true],
    ["an unknown id", 404, UNKNOWN_ID, true],
  ])("answers %s with %i", async (_case, status, id, signedIn) => {
    const { lead } = await setup();
    expect((await request(signedIn ? lead.headers : {}, id)).status).toBe(status);
  });
});
