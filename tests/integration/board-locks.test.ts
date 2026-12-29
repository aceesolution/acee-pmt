import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/db/client";
import { boards, boardStars, user } from "@/db/schema";
import { lockActor } from "@/server/auth/lock-actor";
import { assertOpen, lockBoard } from "@/server/boards/lock-board";
import { insertTeam, waitForBlocked } from "./helpers/db";
import { createUser } from "./helpers/users";

async function insertBoard(closedAt: Date | null = null) {
  const team = await insertTeam(`Team ${randomUUID()}`);
  const creator = await createUser({ role: "admin" });
  const [board] = await db
    .insert(boards)
    .values({ teamId: team.id, name: "Website", createdBy: creator.id, closedAt })
    .returning();
  return { board, creator };
}

describe("lockActor", () => {
  it("returns the role and team the actor has now", async () => {
    const { id } = await createUser({ role: "admin" });
    const team = await insertTeam("Development");
    await db.update(user).set({ role: "member", teamId: team.id }).where(eq(user.id, id));

    await expect(db.transaction((tx) => lockActor(tx, id))).resolves.toEqual({ id, role: "member", teamId: team.id });
  });

  it("refuses a deactivated actor", async () => {
    const { id } = await createUser({ role: "admin" });
    await db.update(user).set({ active: false }).where(eq(user.id, id));

    await expect(db.transaction((tx) => lockActor(tx, id))).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("makes a role change wait until the transaction ends", async () => {
    const { id } = await createUser({ role: "admin" });

    const { change } = await db.transaction(async (tx) => {
      await lockActor(tx, id);
      const change = db.update(user).set({ role: "front_desk" }).where(eq(user.id, id)).execute();
      await waitForBlocked(1);
      return { change };
    });
    await change;
  });
});

describe("lockBoard", () => {
  it("refuses an unknown board", async () => {
    await expect(db.transaction((tx) => lockBoard(tx, randomUUID()))).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("makes a second change to the same board wait", async () => {
    const { board } = await insertBoard();

    const { second } = await db.transaction(async (tx) => {
      await lockBoard(tx, board.id);
      const second = db.transaction((other) => lockBoard(other, board.id));
      await waitForBlocked(1);
      await tx.update(boards).set({ name: "Renamed" }).where(eq(boards.id, board.id));
      return { second };
    });
    // It reads the board after the first change, not as it was when it started waiting.
    expect((await second).name).toBe("Renamed");
  });

  it("does not make reading, starring or changing another board wait", async () => {
    const { board, creator } = await insertBoard();
    const { board: other } = await insertBoard();

    await db.transaction(async (tx) => {
      await lockBoard(tx, board.id);
      await db.transaction(async (free) => {
        // Fails instead of hanging if one of these has to wait.
        await free.execute("set local lock_timeout = '1s'");
        await free.select().from(boards).where(eq(boards.id, board.id));
        await free.insert(boardStars).values({ userId: creator.id, boardId: board.id });
        await lockBoard(free, other.id);
      });
    });
  });
});

describe("assertOpen", () => {
  it("refuses a closed board", async () => {
    const { board } = await insertBoard(new Date());
    expect(() => assertOpen(board)).toThrow(expect.objectContaining({ code: "CONFLICT" }));
  });

  it("accepts an open board", async () => {
    const { board } = await insertBoard();
    expect(() => assertOpen(board)).not.toThrow();
  });
});
