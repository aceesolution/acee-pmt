import { pgEnum, timestamp } from "drizzle-orm/pg-core";
import { roles } from "@/lib/roles";

export const roleEnum = pgEnum("role", roles);

export const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};
