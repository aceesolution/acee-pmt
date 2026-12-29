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
