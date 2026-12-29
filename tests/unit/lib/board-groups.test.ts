import { describe, expect, it } from "vitest";
import { groupBoards } from "@/lib/board-groups";

const board = (id: string, teamId: string, starred = false, closedAt: Date | null = null) => ({
  id,
  teamId,
  starred,
  closedAt,
});

describe("groupBoards", () => {
  it("puts starred boards first, then the own team, then the others, each board once", () => {
    const boards = [board("other", "t2"), board("own", "t1"), board("star-other", "t2", true), board("star-own", "t1", true)];
    expect(groupBoards(boards, "t1").map((g) => [g.title, g.boards.map((b) => b.id)])).toEqual([
      ["Starred", ["star-other", "star-own"]],
      ["Your team", ["own"]],
      ["Other teams", ["other"]],
    ]);
  });

  it("lists closed boards last and nowhere else, also starred ones", () => {
    const boards = [board("closed", "t1", true, new Date()), board("own", "t1")];
    expect(groupBoards(boards, "t1").map((g) => [g.title, g.boards.map((b) => b.id)])).toEqual([
      ["Your team", ["own"]],
      ["Closed boards", ["closed"]],
    ]);
  });

  it("leaves out empty groups", () => {
    expect(groupBoards([board("own", "t1")], "t1").map((g) => g.title)).toEqual(["Your team"]);
    expect(groupBoards([], "t1")).toEqual([]);
  });

  it("does not speak of other teams to someone without a team", () => {
    expect(groupBoards([board("a", "t1")], null).map((g) => g.title)).toEqual(["All teams"]);
  });
});
