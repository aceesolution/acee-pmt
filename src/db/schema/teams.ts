import { pgTable, text, uuid } from "drizzle-orm/pg-core";
import { timestamps } from "./columns";

export const teams = pgTable("teams", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
  ...timestamps,
});
