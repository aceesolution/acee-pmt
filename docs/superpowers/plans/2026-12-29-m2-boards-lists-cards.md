# M2: Boards, Lists, Cards, Drag and Drop — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan PR by PR. Also required: validation-matrix for every write path, small-prs for branches, commit-conventions for commits.

**Goal:** Staff open a team board, add lists and cards, and drag cards between lists, through the same `/api/v1` API that the Flutter apps use.

**Architecture:** Each feature keeps the M1 shape: `src/server/<feature>/{schemas,service,openapi}.ts`, thin route files, React pages that call the API. Every write runs in one transaction that locks the actor, then the board, checks the permission, writes the change and writes an `activity` row. The server computes every position; clients only say which item the moved one comes after.

**Tech Stack:** as M1, plus `fractional-indexing` 4.0.0 (order keys), `@dnd-kit/core` 6.3.1 and `@dnd-kit/sortable` 10.0.0 (drag and drop).

**Spec:** `docs/superpowers/specs/2026-12-27-team-board-design.md`, milestone M2 in section 8.

## How this plan is written

This file fixes what must not change between PRs: scope, rules, tables, locking, API and PR order. PR 1 has complete code because the others build on it. For PRs 2–14, the implementer first turns the rules and test list below into failing tests, then writes the code. The code is not written out here, because the M1 plan's snippets became wrong as review changed the real code.

## Scope

| In M2 | Later |
|---|---|
| Boards: create, rename, colour, star, close, reopen | Copy board, list or card (end of M3, when cards have all their fields); image background (M3 uploads) |
| Lists: create, rename, reorder, archive, restore, limit, Done marker, collapse | Move a list to another board (end of M3) |
| Cards: create, title, client project, move within a board, archive, restore | Description, priority, members, labels, dates, cover, checklists, comments, attachments, watching, move to another board (M3) |
| `activity` rows are written | Activity is shown (M3); live updates and notifications (M4); search and filters (M5) |

Until M4, other people's changes appear when the page is reloaded or after your own next change.

## Decisions that need approval

The spec leaves these open, or this plan differs from it.

| # | Decision | Why |
|---|---|---|
| D1 | A move sends `afterCardId` (null = top), not the spec's `position`. The server computes the key | Two people moving at once cannot produce the same or an invalid key, and the Flutter app needs no key library |
| D2 | When a new key is longer than 50 characters, the list is renumbered in the same transaction, not by a worker job | Lists are small, and there is no moment with a half-renumbered list |
| D3 | Board name 1–60 characters, list name 1–60, card title 1–200. Same one-line rules as team names. Names may repeat | The spec gives no lengths |
| D4 | Board colour is one of `green`, `blue`, `teal`, `purple`, `pink`, `orange`, `red`, `grey`; default `green` | Fixed names let web and Flutter each choose matching shades |
| D5 | List limit: whole number 1–999, or none. Going over it only warns | Spec: "visual warning" |
| D6 | Moving the Done marker sets `completed_at` on cards in the new Done list and clears it on cards in the old one. No notifications | Keeps "in Done" and "completed" the same thing |
| D7 | A closed board can be viewed and starred, but every change except reopening gets 409 | Same as Trello |
| D8 | A restored card or list goes to the end. A card whose list is archived cannot be restored until the list is: 409 | Its old place may be taken |
| D9 | A card's client project can be any project that is not archived, of any team | A media card may be for a development client |
| D10 | A board cannot be moved to another team | Not in the spec; it would change who can edit it |

## Rules for every write

1. **Lock order: actor, then board.** `lockActor` reads role, team and active state again inside the transaction, so a person demoted or moved during the request gets 403. `lockBoard` uses `for no key update`, so two changes to one board run one after the other. Reading a board never waits.
2. **Permission is checked after both locks**, with the locked actor and the board's team.
3. **Order of answers:** 401, then 422 (body), 404, 403, 409.
4. **Activity:** one row per change, in the same transaction. A request that changes nothing writes no row.
5. **Card version:** each card edit, move, archive or restore requires `version` and adds 1. A stale one gets 409 with `details.card`, the current card. Renumbering (D2) and moving the Done marker (D6) do not change the version.
6. **Responses** list their fields explicitly, as in M1. No `position` is returned: arrays come in order.

### Permissions

| Action | Admin | Team lead | Member | Front desk |
|---|---|---|---|---|
| `boards.view`, star | all | all | all | all |
| `boards.manage` (create, rename, colour, close, reopen) | all | own team | – | – |
| `lists.manage` | all | own team | – | – |
| `cards.create` | all | own team | own team | all |
| `cards.edit` (title, project, move) | all | own team | own team | – |
| `cards.archive` (archive, restore) | all | own team | – | – |

## API

| Method and path | Body | Answer |
|---|---|---|
| GET `/boards?includeClosed=` | | `{boards:[Board]}`, by name without regard to case, then id |
| POST `/boards` | `{teamId, name, background?}` | 201 `{board}`; creates To Do, In Progress, Review, Done |
| GET `/boards/{id}` | | `{board, columns:[Column], cards:[Card]}`, active items only |
| PATCH `/boards/{id}` | `{name?, background?, closed?}` | `{board}` |
| PUT, DELETE `/boards/{id}/star` | | 204, also when repeated |
| GET `/boards/{id}/archived` | | `{columns, cards}`, newest first |
| POST `/boards/{id}/columns` | `{name}` | 201 `{column}`, at the end |
| PATCH `/columns/{id}` | `{name?, wipLimit?, archived?}` | `{column}` |
| PATCH `/columns/{id}/move` | `{afterColumnId}` | `{column}` |
| POST `/columns/{id}/make-done` | | `{column}` |
| POST `/columns/{id}/cards` | `{title, projectId?}` | 201 `{card}`, at the bottom |
| GET `/cards/{id}` | | `{card}`, also when archived |
| PATCH `/cards/{id}` | `{version, title?, projectId?, archived?}` | `{card}` |
| PATCH `/cards/{id}/move` | `{version, columnId, afterCardId}` | `{card}` |

- `Board`: `id, teamId, name, background, closedAt, starred`
- `Column`: `id, boardId, name, isDone, wipLimit, archivedAt`
- `Card`: `id, boardId, columnId, projectId, title, version, createdBy, completedAt, archivedAt, createdAt, updatedAt`

A PATCH that mixes `archived` with fields of a weaker permission needs both permissions.

### Conflicts and invalid references

| Case | Answer |
|---|---|
| Any change on a closed board, except reopening | 409 |
| Archive a list that has active cards | 409 |
| Archive the Done list | 409 |
| Make an archived list the Done list, or move it | 409 |
| Edit or move an archived card, or create a card in an archived list | 409 |
| `afterCardId` is not an active card of the target list, or is the card itself | 422 on `afterCardId` |
| `columnId` is not an active list of the same board | 422 on `columnId` |
| `afterColumnId` is not an active list of the same board, or is the list itself | 422 on `afterColumnId` |
| `projectId` unknown or archived (checked only when sent and different from the stored one) | 422 on `projectId` |

A stale `version` is reported before the 422 cases, so a client with old data receives the current card.

## Pull requests

Each has its own branch from the updated `main`. Sizes are estimates of hand-written lines with tests.

| PR | Branch | Contents | Lines |
|---|---|---|---|
| 1 | `feat/board-schema` | Tables, migration, order keys, team permissions, locks | 350 |
| 2 | `feat/board-create` | API: create, list and get boards | 380 |
| 3 | `feat/board-settings` | API: rename, colour, close, reopen, star | 320 |
| 4 | `feat/list-api` | API: create, rename, limit, archive, restore | 380 |
| 5 | `feat/list-order` | API: move a list, move the Done marker | 280 |
| 6 | `feat/card-create` | API: create, read and edit a card | 380 |
| 7 | `feat/card-move` | API: move a card | 330 |
| 8 | `feat/card-archive` | API: archive, restore, archived items | 260 |
| 9 | `feat/board-pages` | Web: boards on the home page, create a board, view a board | 380 |
| 10 | `feat/board-menu` | Web: rename, colour, star, close, reopen | 280 |
| 11 | `feat/list-editing` | Web: add, rename, limit, archive, Done marker, collapse | 380 |
| 12 | `feat/card-screens` | Web: add a card, card pop-up with its own URL, "Move to…" form | 390 |
| 13 | `feat/card-drag` | Web: drag cards with mouse, touch and keyboard | 350 |
| 14 | `feat/list-drag` | Web: drag lists; archived items panel with restore | 330 |

After PR 8 the Flutter developer has the whole M2 API. After PR 14: review-swarm over the milestone, then fixes as small PRs.

Each API PR also regenerates `openapi/openapi.json`, adds its matrix to "Validation rules" in the spec and updates `docs/api-guide.md` where a client needs to know a rule.

---

## PR 1: tables, order keys, permissions, locks

**Files**
- Create: `src/db/schema/boards.ts`, `src/lib/board-backgrounds.ts`, `src/server/ordering/position.ts`, `src/server/auth/lock-actor.ts`, `src/server/boards/lock-board.ts`
- Modify: `src/db/schema/index.ts`, `src/server/permissions/permissions.ts`, `package.json`, `pnpm-lock.yaml`
- Generate: `drizzle/0002_boards.sql`
- Test: `tests/unit/ordering/position.test.ts`, `tests/unit/permissions/permissions.test.ts`, `tests/integration/board-schema.test.ts`, `tests/integration/board-locks.test.ts`

### Task 1: tables

- [ ] **Step 1: failing tests** in `tests/integration/board-schema.test.ts`, inserting rows directly:
  - `refuses a second active Done list on a board`
  - `allows another Done list when the first is archived`
  - `sorts positions by byte order`: insert `a1`, `Zz`, `a0V`, `a0`; expect `Zz, a0, a0V, a1`
  - `refuses a card whose list is on another board`
  - `refuses a list limit of 0`

  Run `pnpm exec vitest run --project integration tests/integration/board-schema.test.ts`. Expected: FAIL, the tables are not exported.

- [ ] **Step 2: write the tables**

`src/lib/board-backgrounds.ts`

```ts
export const boardBackgrounds = ["green", "blue", "teal", "purple", "pink", "orange", "red", "grey"] as const;
export type BoardBackground = (typeof boardBackgrounds)[number];
```

`src/db/schema/boards.ts`

```ts
import { sql } from "drizzle-orm";
import {
  boolean, check, customType, foreignKey, index, integer, jsonb, pgTable, primaryKey, text, timestamp, unique,
  uniqueIndex, uuid,
} from "drizzle-orm/pg-core";
import { boardBackgrounds } from "@/lib/board-backgrounds";
import { user } from "./auth";
import { timestamps } from "./columns";
import { projects } from "./projects";
import { teams } from "./teams";

/** An order key. Keys compare by byte, which only the "C" collation does on every server. */
const position = customType<{ data: string }>({ dataType: () => 'text collate "C"' });

export const boards = pgTable(
  "boards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    teamId: uuid("team_id").notNull().references(() => teams.id),
    name: text("name").notNull(),
    background: text("background", { enum: boardBackgrounds }).notNull().default("green"),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdBy: uuid("created_by").notNull().references(() => user.id),
    ...timestamps,
  },
  (t) => [index("boards_team_id_idx").on(t.teamId)],
);

export const boardStars = pgTable(
  "board_stars",
  {
    userId: uuid("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    boardId: uuid("board_id").notNull().references(() => boards.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.userId, t.boardId] })],
);

export const columns = pgTable(
  "columns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    boardId: uuid("board_id").notNull().references(() => boards.id),
    name: text("name").notNull(),
    position: position("position").notNull(),
    isDone: boolean("is_done").notNull().default(false),
    wipLimit: integer("wip_limit"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index("columns_board_id_position_idx").on(t.boardId, t.position),
    uniqueIndex("columns_one_done_per_board").on(t.boardId).where(sql`${t.isDone} and ${t.archivedAt} is null`),
    // The target of the card's foreign key, which keeps a card and its list on one board.
    unique("columns_id_board_id_unique").on(t.id, t.boardId),
    check("columns_wip_limit_range", sql`${t.wipLimit} between 1 and 999`),
  ],
);

export const cards = pgTable(
  "cards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    boardId: uuid("board_id").notNull().references(() => boards.id),
    columnId: uuid("column_id").notNull(),
    projectId: uuid("project_id").references(() => projects.id),
    title: text("title").notNull(),
    position: position("position").notNull(),
    version: integer("version").notNull().default(1),
    createdBy: uuid("created_by").notNull().references(() => user.id),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "cards_column_on_same_board_fk",
      columns: [t.columnId, t.boardId],
      foreignColumns: [columns.id, columns.boardId],
    }),
    index("cards_column_id_position_idx").on(t.columnId, t.position),
    index("cards_board_id_idx").on(t.boardId),
    index("cards_project_id_idx").on(t.projectId),
  ],
);

export const activity = pgTable(
  "activity",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    boardId: uuid("board_id").notNull().references(() => boards.id),
    cardId: uuid("card_id").references(() => cards.id),
    actorId: uuid("actor_id").notNull().references(() => user.id),
    type: text("type").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("activity_board_id_created_at_idx").on(t.boardId, t.createdAt),
    index("activity_card_id_created_at_idx").on(t.cardId, t.createdAt),
  ],
);
```

Add `export * from "./boards";` to `src/db/schema/index.ts`.

- [ ] **Step 3:** `pnpm db:generate --name boards`. Read `drizzle/0002_boards.sql`: both `position` columns must say `text collate "C" NOT NULL`, and the partial index must have its `WHERE`. Nothing may alter an M1 table.
- [ ] **Step 4:** run the test file again. Expected: 5 passed.
- [ ] **Step 5:** `git add src/db/schema/boards.ts src/db/schema/index.ts src/lib/board-backgrounds.ts drizzle tests/integration/board-schema.test.ts && git commit -m 'feat(db): add boards, lists, cards and activity tables'`

### Task 2: order keys

- [ ] **Step 1: failing tests** in `tests/unit/ordering/position.test.ts`

```ts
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
```

  Run `pnpm exec vitest run --project unit tests/unit/ordering`. Expected: FAIL, module not found.

- [ ] **Step 2:** `pnpm add --save-exact fractional-indexing@4.0.0`, then `src/server/ordering/position.ts`

```ts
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
```

- [ ] **Step 3:** run again. Expected: 6 passed.
- [ ] **Step 4:** `git add package.json pnpm-lock.yaml src/server/ordering tests/unit/ordering && git commit -m 'feat(ordering): compute order keys for lists and cards'`

### Task 3: permissions for a team's board

- [ ] **Step 1: failing test**, added to `tests/unit/permissions/permissions.test.ts`

```ts
const OWN = "00000000-0000-4000-8000-000000000001";
const OTHER = "00000000-0000-4000-8000-000000000002";

describe("canOnTeam", () => {
  // Columns: own team, other team.
  it.each([
    ["admin", "boards.manage", true, true],
    ["admin", "lists.manage", true, true],
    ["admin", "cards.create", true, true],
    ["admin", "cards.edit", true, true],
    ["admin", "cards.archive", true, true],
    ["team_lead", "boards.manage", true, false],
    ["team_lead", "lists.manage", true, false],
    ["team_lead", "cards.create", true, false],
    ["team_lead", "cards.edit", true, false],
    ["team_lead", "cards.archive", true, false],
    ["member", "boards.manage", false, false],
    ["member", "lists.manage", false, false],
    ["member", "cards.create", true, false],
    ["member", "cards.edit", true, false],
    ["member", "cards.archive", false, false],
    ["front_desk", "boards.manage", false, false],
    ["front_desk", "lists.manage", false, false],
    ["front_desk", "cards.create", true, true],
    ["front_desk", "cards.edit", false, false],
    ["front_desk", "cards.archive", false, false],
  ] as const)("%s, %s", (role, action, own, other) => {
    const actor = { id: OWN, role, teamId: OWN };
    expect(canOnTeam(actor, action, OWN)).toBe(own);
    expect(canOnTeam(actor, action, OTHER)).toBe(other);
  });

  it("gives an admin without a team every board", () => {
    expect(canOnTeam({ id: OWN, role: "admin", teamId: null }, "cards.edit", OTHER)).toBe(true);
  });
});
```

  Expected: FAIL, `canOnTeam` is not exported.

- [ ] **Step 2:** in `permissions.ts`, add `"boards.view"` to `Action` with the rule `anyone`, and:

```ts
export type TeamAction = "boards.manage" | "lists.manage" | "cards.create" | "cards.edit" | "cards.archive";

const isLead = (a: Actor) => a.role === "team_lead";
const isLeadOrMember = (a: Actor) => isLead(a) || a.role === "member";

/** Who may act on their own team's boards, and who on every board. */
const teamRules: Record<TeamAction, { own: (actor: Actor) => boolean; every: (actor: Actor) => boolean }> = {
  "boards.manage": { own: isLead, every: isAdmin },
  "lists.manage": { own: isLead, every: isAdmin },
  "cards.create": { own: isLeadOrMember, every: (a) => isAdmin(a) || a.role === "front_desk" },
  "cards.edit": { own: isLeadOrMember, every: isAdmin },
  "cards.archive": { own: isLead, every: isAdmin },
};

export function canOnTeam(actor: Actor, action: TeamAction, teamId: string): boolean {
  const rule = teamRules[action];
  return rule.every(actor) || (actor.teamId === teamId && rule.own(actor));
}

export function assertCanOnTeam(actor: Actor, action: TeamAction, teamId: string): void {
  if (!canOnTeam(actor, action, teamId)) {
    throw new ApiError("FORBIDDEN", "You don't have permission to do this");
  }
}
```

- [ ] **Step 3:** run `pnpm test:unit`. Expected: all pass.
- [ ] **Step 4:** `git add src/server/permissions tests/unit/permissions && git commit -m 'feat(permissions): add rules for boards, lists and cards'`

### Task 4: locks

- [ ] **Step 1: failing tests** in `tests/integration/board-locks.test.ts`
  - `returns the role and team the actor has now`: change them in the database after reading the session user
  - `refuses a deactivated actor with 403`
  - `makes a role change wait until the transaction ends` (with `waitForBlocked(1)`)
  - `returns 404 for an unknown board`
  - `refuses a closed board with 409` and `returns a closed board when asked to`
  - `makes a second change to the same board wait`
  - `does not make a reader or a change to another board wait`

- [ ] **Step 2:** `src/server/auth/lock-actor.ts`

```ts
import { eq } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { user } from "@/db/schema";
import { ApiError } from "@/server/http/errors";
import type { Actor } from "@/server/permissions/permissions";

/**
 * The actor as they are now: the session was read before this transaction, so their role or team may
 * have changed. They cannot change again until it ends. It must be the transaction's first lock.
 */
export async function lockActor(tx: Tx, userId: string): Promise<Actor> {
  const [actor] = await tx
    .select({ id: user.id, role: user.role, teamId: user.teamId, active: user.active })
    .from(user)
    .where(eq(user.id, userId))
    .for("share");
  if (!actor?.active) throw new ApiError("FORBIDDEN", "You don't have permission to do this");
  return { id: actor.id, role: actor.role, teamId: actor.teamId };
}
```

`src/server/boards/lock-board.ts`

```ts
import { eq } from "drizzle-orm";
import type { Tx } from "@/db/client";
import { boards } from "@/db/schema";
import { ApiError } from "@/server/http/errors";

/** Changes to one board run one after the other, so what a transaction reads after this stays true. */
export async function lockBoard(tx: Tx, boardId: string) {
  // Not "update": starring a board only needs its row to keep existing.
  const [board] = await tx.select().from(boards).where(eq(boards.id, boardId)).for("no key update");
  if (!board) throw new ApiError("NOT_FOUND", "Board not found");
  return board;
}

/** Call it after the permission check, so that 403 comes before 409. */
export function assertOpen(board: { closedAt: Date | null }): void {
  if (board.closedAt) throw new ApiError("CONFLICT", "This board is closed. Reopen it to make changes.");
}
```

- [ ] **Step 3:** run the file. Expected: all pass. Then `pnpm lint && pnpm typecheck`.
- [ ] **Step 4:** `git add src/server/auth/lock-actor.ts src/server/boards tests/integration/board-locks.test.ts && git commit -m 'feat(boards): lock the actor and board for each change'`

---

## PRs 2–8: API

Every PR tests, for each of its endpoints: no session 401; each role on its own and another team's board; id not a UUID 422; unknown id 404; closed board 409; the exact response fields; one activity row with the right type, and none after a refused request. Each write also has one race test: the actor is demoted while the request is in flight. A list or card is looked up without a lock to find its board, and read again after the board is locked.

| PR | Files | Tests beyond the common ones | Activity types |
|---|---|---|---|
| 2 | `src/server/boards/{schemas,service,openapi}.ts`, `src/server/activity/service.ts`, `api/v1/boards/route.ts`, `api/v1/boards/[id]/route.ts` | name rules (M1 set, 60/61); each colour, an unknown one; unknown team; four default lists in order with Done marked; closed boards hidden by default; `starred` is per user; archived items are left out | `board.created` |
| 3 | boards service, `api/v1/boards/[id]/star/route.ts` | empty body 422; closing twice keeps the first date; reopening; rename and reopen together; star twice, unstar twice; any role may star, also a closed board | `board.renamed`, `board.background_changed`, `board.closed`, `board.reopened` |
| 4 | `src/server/columns/{schemas,service,openapi}.ts`, `api/v1/boards/[id]/columns/route.ts`, `api/v1/columns/[id]/route.ts` | name rules; limit 1, 999, null accepted, 0, 1000, 1.5, "5" refused; archive with an active card, with only archived cards; the Done list; restore goes to the end | `column.created`, `column.renamed`, `column.limit_changed`, `column.archived`, `column.restored` |
| 5 | columns service, `api/v1/columns/[id]/move/route.ts`, `api/v1/columns/[id]/make-done/route.ts` | first, middle, last; after itself; a list of another board; an archived list; same place writes nothing; the marker moves `completed_at`; two simultaneous make-done requests leave one Done list | `column.moved`, `column.made_done` |
| 6 | `src/server/cards/{schemas,service,openapi}.ts`, `api/v1/columns/[id]/cards/route.ts`, `api/v1/cards/[id]/route.ts` | title rules (200/201); project unknown, archived, null, unchanged but since archived; created in Done sets `completed_at`; stale version returns the current card; two simultaneous edits give one 200 and one 409 | `card.created`, `card.renamed`, `card.project_changed` |
| 7 | cards service, `api/v1/cards/[id]/move/route.ts` | top, middle, bottom, empty list; into Done, out of Done, within Done keeps the date; after itself; after a card of another list; a list of another board; same place writes nothing and keeps the version; renumbering keeps the order; two simultaneous moves to one place give two different keys | `card.moved` |
| 8 | cards service, `api/v1/boards/[id]/archived/route.ts` | restore goes to the end; restore into an archived list; edit or move while archived; restoring into Done keeps `completed_at` | `card.archived`, `card.restored` |

## PRs 9–14: web

Use frontend-design and good-css, and the existing tokens in `globals.css`. Read the matching guide in `node_modules/next/dist/docs/` first. Actions a user cannot take are hidden with `canOnTeam`; the server still decides. Every screen is checked at 375 px and 1280 px, by keyboard, and for focus after each action.

| PR | Screens and behaviour | Browser test |
|---|---|---|
| 9 | Home: starred boards first, then own team, then others. "Create board" for those who may. `/boards/[id]`: lists side by side, wider than the normal page, each list scrolling by itself. Empty and not-found states | A lead creates a board and sees four lists |
| 10 | Board menu: rename, colour, close, reopen; star button. Closed boards are listed under "Closed boards" | A closed board shows no edit controls and can be reopened |
| 11 | Add list at the end; list menu: rename, limit, archive, make Done. The count turns to a warning, in words too, above the limit. Collapse is remembered in `localStorage`, read after hydration | A member sees no list menu; a limit warning appears |
| 12 | "Add a card" stays open for the next title. The card opens at `/boards/[id]/cards/[cardId]`, as a pop-up from the board and as a page on reload. Title, project, "Move to…" (list and place), archive. A 409 shows the current card and says that someone else changed it | Create, open by URL, move with the form, archive |
| 13 | Drag with mouse, touch (long press, so the page still scrolls) and keyboard, with spoken messages. The card moves at once; on an error it returns and the reason is shown. A second drag of the same card waits for the first answer, because it needs the new version | Create a card and drag it to Done; it is still there after reload |
| 14 | Drag lists by their header. Archived panel with restore for leads and admins | Reorder lists; archive and restore a card |

`@dnd-kit/core` was last released in December 2024 but is stable and accepts React 19. Its successor `@dnd-kit/react` is still 0.5. PR 13 begins with a small trial of `core` with React 19.3 in the production build; if it fails, stop and ask before changing library.

## Done when

- Every row of the permission table and of the conflict table has a passing test.
- CI passes on `main` after PR 14, and a person has dragged cards in Safari and on a real phone.
- `docs/api-guide.md` explains versions, 409 handling, `afterCardId`, and closed boards for the Flutter developer.
