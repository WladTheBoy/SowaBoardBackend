import {
  boolean,
  integer,
  pgTable,
  pgEnum,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

export const TICKET_STATUSES = ["todo", "in-progress", "done"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const TICKET_PRIORITIES = ["Niedrig", "Mittel", "Hoch"] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];

export const PROJECT_COLORS = ["violet", "orange", "cyan"] as const;
export type ProjectColor = (typeof PROJECT_COLORS)[number];
export const projectColorEnum = pgEnum("project_color", PROJECT_COLORS);

export const USER_ROLES = ["admin", "user"] as const;
export type UserRole = (typeof USER_ROLES)[number];
export const userRoleEnum = pgEnum("user_role", USER_ROLES);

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
    role: userRoleEnum("role").notNull().default("user"),
  },
  (table) => [unique("users_username_unique").on(table.username)],
);

export const projects = pgTable("projects", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").references(() => users.id),
  name: text("name").notNull(),
  color: projectColorEnum("color").notNull(),
});

export const pages = pgTable("pages", {
  id: uuid("id").defaultRandom().primaryKey(),
  projectId: uuid("project_id")
    .notNull()
    .references(() => projects.id),
  title: text("title").notNull().default("Unbenannte Seite"),
  content: text("content"),
  icon: text("icon"),
  parentId: uuid("parent_id").references((): AnyPgColumn => pages.id),
  order: integer("order").notNull().default(0),
  createdById: uuid("created_by_id")
    .notNull()
    .references(() => users.id),
  updatedById: uuid("updated_by_id").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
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
