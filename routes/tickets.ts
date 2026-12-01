import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { and, eq, exists } from "drizzle-orm";
import { authMiddleware, type AuthEnv } from "../auth";
import { db } from "../db";
import {
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  ticketPriorities,
  ticketStatuses,
  projects,
  tickets,
} from "../db/schema";
import { validationErrorResponse } from "../validation";

const ticketStatusSchema = z.enum(TICKET_STATUSES);
const ticketPrioritySchema = z.enum(TICKET_PRIORITIES);

const ticketSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  title: z.string(),
  description: z.string(),
  priority: ticketPrioritySchema,
  assignee: z.string(),
  status: ticketStatusSchema,
  label: z.string(),
});

const ticketInputSchema = z.object({
  projectId: z.uuid(),
  title: z.string().trim().min(1).max(200),
  description: z.string(),
  priority: ticketPrioritySchema,
  assignee: z.string().min(1),
  status: ticketStatusSchema,
  label: z.string().min(1),
});

const ticketIdParams = z.object({ id: z.uuid() });
const errorSchema = z.object({ error: z.string() });

function reportDatabaseError(operation: string, error: unknown): void {
  console.error(`Ticket ${operation} failed:`, error);
}

function ticketOwnedByUser(userId: string) {
  return exists(
    db
      .select({ id: projects.id })
      .from(projects)
      .where(and(eq(projects.id, tickets.projectId), eq(projects.userId, userId))),
  );
}

const ticketFields = {
  id: tickets.id,
  projectId: tickets.projectId,
  title: tickets.title,
  description: tickets.description,
  priority: tickets.priority,
  assignee: tickets.assignee,
  status: tickets.status,
  label: tickets.label,
};

export const ticketsRoutes = new OpenAPIHono<AuthEnv>();
ticketsRoutes.use("/tickets", authMiddleware);
ticketsRoutes.use("/tickets/*", authMiddleware);
ticketsRoutes.use("/ticket-statuses", authMiddleware);
ticketsRoutes.use("/ticket-priorities", authMiddleware);

ticketsRoutes.openapi(
  createRoute({
    method: "get",
    path: "/ticket-statuses",
    summary: "List ticket statuses",
    tags: ["Ticket Statuses"],
    security: [{ BearerAuth: [] }],
    responses: {
      200: {
        description: "Available ticket statuses",
        content: { "application/json": { schema: z.array(ticketStatusSchema) } },
      },
      500: {
        description: "Could not list ticket statuses",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    try {
      const rows = await db.select({ value: ticketStatuses.value }).from(ticketStatuses);
      return c.json(rows.map((row) => row.value), 200);
    } catch (error) {
      reportDatabaseError("status listing", error);
      return c.json({ error: "Could not list ticket statuses" }, 500);
    }
  },
);

ticketsRoutes.openapi(
  createRoute({
    method: "get",
    path: "/ticket-priorities",
    summary: "List ticket priorities",
    tags: ["Ticket Priorities"],
    security: [{ BearerAuth: [] }],
    responses: {
      200: {
        description: "Available ticket priorities",
        content: {
          "application/json": { schema: z.array(ticketPrioritySchema) },
        },
      },
      500: {
        description: "Could not list ticket priorities",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    try {
      const rows = await db
        .select({ value: ticketPriorities.value })
        .from(ticketPriorities);
      return c.json(rows.map((row) => row.value), 200);
    } catch (error) {
      reportDatabaseError("priority listing", error);
      return c.json({ error: "Could not list ticket priorities" }, 500);
    }
  },
);

ticketsRoutes.openapi(
  createRoute({
    method: "post",
    path: "/tickets",
    summary: "Create a ticket",
    tags: ["Tickets"],
    security: [{ BearerAuth: [] }],
    request: {
      body: {
        content: {
          "application/json": { schema: ticketInputSchema },
        },
      },
    },
    responses: {
      201: {
        description: "Ticket created",
        content: { "application/json": { schema: ticketSchema } },
      },
      400: validationErrorResponse,
      404: {
        description: "Project not found",
        content: { "application/json": { schema: errorSchema } },
      },
      500: {
        description: "Could not create ticket",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    const ticket = c.req.valid("json");
    try {
      const [project] = await db
        .select({ id: projects.id })
        .from(projects)
        .where(
          and(
            eq(projects.id, ticket.projectId),
            eq(projects.userId, c.get("authenticatedUser").id),
          ),
        )
        .limit(1);
      if (!project) {
        return c.json({ error: "Project not found" }, 404);
      }

      const [created] = await db.insert(tickets).values(ticket).returning();
      return c.json(created!, 201);
    } catch (error) {
      reportDatabaseError("creation", error);
      return c.json({ error: "Could not create ticket" }, 500);
    }
  },
);

ticketsRoutes.openapi(
  createRoute({
    method: "get",
    path: "/tickets",
    summary: "List tickets",
    tags: ["Tickets"],
    security: [{ BearerAuth: [] }],
    responses: {
      200: {
        description: "Tickets returned",
        content: { "application/json": { schema: z.array(ticketSchema) } },
      },
      500: {
        description: "Could not list tickets",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    try {
      const result = await db
        .select(ticketFields)
        .from(tickets)
        .innerJoin(projects, eq(tickets.projectId, projects.id))
        .where(eq(projects.userId, c.get("authenticatedUser").id));
      return c.json(result, 200);
    } catch (error) {
      reportDatabaseError("listing", error);
      return c.json({ error: "Could not list tickets" }, 500);
    }
  },
);

ticketsRoutes.openapi(
  createRoute({
    method: "get",
    path: "/tickets/{id}",
    summary: "Get a ticket",
    tags: ["Tickets"],
    security: [{ BearerAuth: [] }],
    request: { params: ticketIdParams },
    responses: {
      200: {
        description: "Ticket returned",
        content: { "application/json": { schema: ticketSchema } },
      },
      400: validationErrorResponse,
      404: {
        description: "Ticket not found",
        content: { "application/json": { schema: errorSchema } },
      },
      500: {
        description: "Could not get ticket",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    const { id } = c.req.valid("param");
    try {
      const [ticket] = await db
        .select(ticketFields)
        .from(tickets)
        .innerJoin(projects, eq(tickets.projectId, projects.id))
        .where(
          and(
            eq(tickets.id, id),
            eq(projects.userId, c.get("authenticatedUser").id),
          ),
        )
        .limit(1);
      if (!ticket) {
        return c.json({ error: "Ticket not found" }, 404);
      }

      return c.json(ticket, 200);
    } catch (error) {
      reportDatabaseError("lookup", error);
      return c.json({ error: "Could not get ticket" }, 500);
    }
  },
);

ticketsRoutes.openapi(
  createRoute({
    method: "patch",
    path: "/tickets/{id}",
    summary: "Update a ticket",
    tags: ["Tickets"],
    security: [{ BearerAuth: [] }],
    request: {
      params: ticketIdParams,
      body: {
        content: {
          "application/json": {
            schema: ticketInputSchema
              .partial()
              .refine((body) => Object.keys(body).length > 0),
          },
        },
      },
    },
    responses: {
      200: {
        description: "Ticket updated",
        content: { "application/json": { schema: ticketSchema } },
      },
      400: validationErrorResponse,
      404: {
        description: "Ticket or project not found",
        content: { "application/json": { schema: errorSchema } },
      },
      500: {
        description: "Could not update ticket",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    const { id } = c.req.valid("param");
    const changes = c.req.valid("json");
    const userId = c.get("authenticatedUser").id;
    try {
      if (changes.projectId !== undefined) {
        const [project] = await db
          .select({ id: projects.id })
          .from(projects)
          .where(
            and(
              eq(projects.id, changes.projectId),
              eq(projects.userId, userId),
            ),
          )
          .limit(1);
        if (!project) {
          return c.json({ error: "Project not found" }, 404);
        }
      }

      const [ticket] = await db
        .update(tickets)
        .set(changes)
        .where(and(eq(tickets.id, id), ticketOwnedByUser(userId)))
        .returning();
      if (!ticket) {
        return c.json({ error: "Ticket not found" }, 404);
      }

      return c.json(ticket, 200);
    } catch (error) {
      reportDatabaseError("update", error);
      return c.json({ error: "Could not update ticket" }, 500);
    }
  },
);

ticketsRoutes.openapi(
  createRoute({
    method: "delete",
    path: "/tickets/{id}",
    summary: "Delete a ticket",
    tags: ["Tickets"],
    security: [{ BearerAuth: [] }],
    request: { params: ticketIdParams },
    responses: {
      204: { description: "Ticket deleted" },
      400: validationErrorResponse,
      404: {
        description: "Ticket not found",
        content: { "application/json": { schema: errorSchema } },
      },
      500: {
        description: "Could not delete ticket",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    const { id } = c.req.valid("param");
    try {
      const [ticket] = await db
        .delete(tickets)
        .where(
          and(
            eq(tickets.id, id),
            ticketOwnedByUser(c.get("authenticatedUser").id),
          ),
        )
        .returning({ id: tickets.id });
      if (!ticket) {
        return c.json({ error: "Ticket not found" }, 404);
      }

      return c.body(null, 204);
    } catch (error) {
      reportDatabaseError("deletion", error);
      return c.json({ error: "Could not delete ticket" }, 500);
    }
  },
);
