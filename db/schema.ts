import { boolean, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    username: text("username").notNull(),
    password: text("password").notNull(),
    isDeleted: boolean("is_deleted").notNull().default(false),
  },
  (table) => [unique("users_username_unique").on(table.username)],
);
