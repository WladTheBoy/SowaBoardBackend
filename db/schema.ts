import {
  boolean,
  pgTable,
  pgEnum,
  text,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

export const TICKET_STATUSES = ["todo", "in-progress", "done"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const TICKET_PRIORITIES = ["Niedrig", "Mittel", "Hoch"] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];

export const PROJECT_COLORS = ["violet", "orange", "cyan"] as const;
export type ProjectColor = (typeof PROJECT_COLORS)[number];
export const projectColorEnum = pgEnum("project_color", PROJECT_COLORS);

export const ticketStatuses = pgTable("ticket_statuses", {
  value: text("value").$type<TicketStatus>().primaryKey(),
});

export const ticketPriorities = pgTable("ticket_priorities", {
  value: text("value").$type<TicketPriority>().primaryKey(),
});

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

export const projects = pgTable("projects", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").references(() => users.id),
  name: text("name").notNull(),
  color: projectColorEnum("color").notNull(),
});

export const tickets = pgTable("tickets", {
  id: uuid("id").defaultRandom().primaryKey(),
  projectId: uuid("project_id")
    .notNull()
    .references(() => projects.id),
  title: text("title").notNull(),
  description: text("description").notNull(),
  priority: text("priority")
    .$type<TicketPriority>()
    .notNull()
    .references(() => ticketPriorities.value),
  assignee: text("assignee").notNull(),
  status: text("status")
    .$type<TicketStatus>()
    .notNull()
    .references(() => ticketStatuses.value),
  label: text("label").notNull(),
});
