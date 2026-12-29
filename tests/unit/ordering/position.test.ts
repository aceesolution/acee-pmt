import { describe, expect, it } from "vitest";
import { MAX_KEY_LENGTH, placeAfter } from "@/server/ordering/position";

const items = [
  { id: "a", position: "a0" },
  { id: "b", position: "a1" },
];

describe("placeAfter", () => {
  it("gives the first item of an empty list a key", () => {
    expect(placeAfter([], null)).toEqual({ position: "a0", renumbered: [] });
  });

  it("places an item at the top", () => {
    expect(placeAfter(items, null)!.position < "a0").toBe(true);
  });

  it("places an item between two others", () => {
    const { position } = placeAfter(items, "a")!;
    expect(position > "a0" && position < "a1").toBe(true);
  });

  it("places an item at the end", () => {
    expect(placeAfter(items, "b")!.position > "a1").toBe(true);
  });

  it("returns null when the item to follow is not in the list", () => {
    expect(placeAfter(items, "other")).toBeNull();
  });

  it("renumbers the list when the key would be too long", () => {
    const low = `a0${"0".repeat(MAX_KEY_LENGTH)}1`;
    const crowded = [
      { id: "a", position: low },
      { id: "b", position: `a0${"0".repeat(MAX_KEY_LENGTH)}2` },
    ];
    const { position, renumbered } = placeAfter(crowded, "a")!;
    expect(renumbered).toEqual([
      { id: "a", position: "a0" },
      { id: "b", position: "a2" },
    ]);
    expect(position).toBe("a1");
  });
});
