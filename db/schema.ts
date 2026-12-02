import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  pgEnum,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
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

export const DEFAULT_THEME_COLOR = "#f7f6f1";
export const DEFAULT_ACCENT_COLOR = "#213b59";

export const PROJECT_MEMBER_ROLES =["owner", "member"] as const;
export type ProjectMemberRole = (typeof PROJECT_MEMBER_ROLES)[number];
export const projectMemberRoleEnum = pgEnum("project_member_role", PROJECT_MEMBER_ROLES);

export const PROJECT_INVITATION_STATUSES = ["pending", "accepted", "declined"] as const;
export type ProjectInvitationStatus = (typeof PROJECT_INVITATION_STATUSES)[number];
export const projectInvitationStatusEnum = pgEnum(
  "project_invitation_status",
  PROJECT_INVITATION_STATUSES,
);

export const FRIENDSHIP_STATUSES = ["pending", "accepted", "declined", "blocked"] as const;
export type FriendshipStatus = (typeof FRIENDSHIP_STATUSES)[number];
export const friendshipStatusEnum = pgEnum("friendship_status", FRIENDSHIP_STATUSES);

export const CONVERSATION_TYPES = ["direct"] as const;
export type ConversationType = (typeof CONVERSATION_TYPES)[number];
export const conversationTypeEnum = pgEnum("conversation_type", CONVERSATION_TYPES);

export const MESSAGE_BODY_MAX_LENGTH = 4000;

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
    // Nullable because accounts created before this column existed have no address.
    email: text("email"),
    password: text("password").notNull(),
    isDeleted: boolean("is_deleted").notNull().default(false),
    role: userRoleEnum("role").notNull().default("user"),
    themeColor: text("theme_color").notNull().default(DEFAULT_THEME_COLOR),
    accentColor: text("accent_color").notNull().default(DEFAULT_ACCENT_COLOR),
  },
  (table) => [
    unique("users_username_unique").on(table.username),
    uniqueIndex("users_email_unique").on(sql`lower(${table.email})`),
  ],
);

export const projects = pgTable("projects", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  color: projectColorEnum("color").notNull(),
});

export const projectMembers = pgTable(
  "project_members",
  {
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    role: projectMemberRoleEnum("role").notNull().default("member"),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.userId] }),
    index("project_members_user_id_idx").on(table.userId),
    uniqueIndex("project_members_single_owner")
      .on(table.projectId)
      .where(sql`${table.role} = 'owner'`),
  ],
);

export const projectInvitations = pgTable(
  "project_invitations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id),
    inviterId: uuid("inviter_id")
      .notNull()
      .references(() => users.id),
    inviteeId: uuid("invitee_id")
      .notNull()
      .references(() => users.id),
    status: projectInvitationStatusEnum("status").notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("project_invitations_pending_unique")
      .on(table.projectId, table.inviteeId)
      .where(sql`${table.status} = 'pending'`),
    index("project_invitations_invitee_id_idx").on(table.inviteeId),
    check("project_invitations_not_self", sql`${table.inviterId} <> ${table.inviteeId}`),
  ],
);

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

export const friendships = pgTable(
  "friendships",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    requesterId: uuid("requester_id")
      .notNull()
      .references(() => users.id),
    addresseeId: uuid("addressee_id")
      .notNull()
      .references(() => users.id),
    status: friendshipStatusEnum("status").notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("friendships_pair_unique").on(
      sql`least(${table.requesterId}, ${table.addresseeId})`,
      sql`greatest(${table.requesterId}, ${table.addresseeId})`,
    ),
    index("friendships_addressee_id_idx").on(table.addresseeId),
    check("friendships_not_self", sql`${table.requesterId} <> ${table.addresseeId}`),
  ],
);

// direct_user_low_id/high_id hold the sorted member pair of a direct chat. The unique index
// guarantees one direct conversation per pair, even under concurrent creation.
export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    type: conversationTypeEnum("type").notNull(),
    directUserLowId: uuid("direct_user_low_id").references(() => users.id),
    directUserHighId: uuid("direct_user_high_id").references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true, precision: 3 }),
  },
  (table) => [
    uniqueIndex("conversations_direct_pair_unique").on(
      table.directUserLowId,
      table.directUserHighId,
    ),
    check(
      "conversations_direct_pair_check",
      sql`${table.type} <> 'direct' or (${table.directUserLowId} is not null and ${table.directUserHighId} is not null and ${table.directUserLowId} < ${table.directUserHighId})`,
    ),
  ],
);

export const conversationMembers = pgTable(
  "conversation_members",
  {
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    lastReadAt: timestamp("last_read_at", { withTimezone: true, precision: 3 }),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.conversationId, table.userId] }),
    index("conversation_members_user_id_idx").on(table.userId),
  ],
);

// Millisecond precision keeps created_at exactly representable as a JS Date,
// which the pagination cursor relies on.
export const messages = pgTable(
  "messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id),
    senderId: uuid("sender_id")
      .notNull()
      .references(() => users.id),
    body: text("body").notNull(),
    clientMessageId: uuid("client_message_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    index("messages_conversation_created_idx").on(
      table.conversationId,
      table.createdAt.desc(),
      table.id.desc(),
    ),
    unique("messages_sender_client_message_unique").on(table.senderId, table.clientMessageId),
    check(
      "messages_body_length",
      sql`char_length(${table.body}) between 1 and ${sql.raw(String(MESSAGE_BODY_MAX_LENGTH))}`,
    ),
  ],
);
