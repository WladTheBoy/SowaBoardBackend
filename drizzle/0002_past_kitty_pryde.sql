CREATE TABLE "ticket_priorities" (
	"value" text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ticket_statuses" (
	"value" text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tickets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" text NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"priority" text NOT NULL,
	"assignee" text NOT NULL,
	"status" text NOT NULL,
	"label" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_priority_ticket_priorities_value_fk" FOREIGN KEY ("priority") REFERENCES "public"."ticket_priorities"("value") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_status_ticket_statuses_value_fk" FOREIGN KEY ("status") REFERENCES "public"."ticket_statuses"("value") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
INSERT INTO "ticket_statuses" ("value") VALUES ('todo'), ('in-progress'), ('done');--> statement-breakpoint
INSERT INTO "ticket_priorities" ("value") VALUES ('Niedrig'), ('Mittel'), ('Hoch');