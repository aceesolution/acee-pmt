import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";

type Item = { id: string; position: string };

export const MAX_KEY_LENGTH = 50;

/**
 * The key for an item placed after `afterId` (null: at the top). `items` are the others in the list, in
 * order, without the item being placed. When keys have grown too long, `renumbered` holds a new key for
 * each of them. Null when `afterId` is not in the list.
 */
export function placeAfter(
  items: Item[],
  afterId: string | null,
): { position: string; renumbered: Item[] } | null {
  const index = afterId === null ? 0 : items.findIndex((item) => item.id === afterId) + 1;
  if (afterId !== null && index === 0) return null;

  const position = generateKeyBetween(items[index - 1]?.position, items[index]?.position);
  if (position.length <= MAX_KEY_LENGTH) return { position, renumbered: [] };

  const keys = generateNKeysBetween(null, null, items.length + 1);
  const [own] = keys.splice(index, 1);
  return { position: own, renumbered: items.map(({ id }, i) => ({ id, position: keys[i] })) };
}
