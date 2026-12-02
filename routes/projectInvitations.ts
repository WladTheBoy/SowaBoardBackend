import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { and, asc, eq, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { authMiddleware, type AuthEnv } from "../auth";
import { db } from "../db";
import { isUniqueViolation } from "../db/errors";
import { areFriends } from "../db/friendships";
import { getProjectRole } from "../db/projectAccess";
import {
  PROJECT_COLORS,
  PROJECT_INVITATION_STATUSES,
  PROJECT_MEMBER_ROLES,
  projectInvitations,
  projectMembers,
  projects,
  users,
} from "../db/schema";
import { validationErrorResponse, validationErrorSchema } from "../validation";

const userSummarySchema = z.object({ id: z.uuid(), username: z.string() });

const projectInvitationSchema = z.object({
  id: z.uuid(),
  project: z.object({ id: z.uuid(), name: z.string(), color: z.enum(PROJECT_COLORS) }),
  inviter: userSummarySchema,
  invitee: userSummarySchema,
  status: z.enum(PROJECT_INVITATION_STATUSES),
  createdAt: z.iso.datetime(),
});

const createInvitationBody = z.object({
  userId: z.uuid().describe("Id of the friend to invite"),
});

const joinedProjectSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  color: z.enum(PROJECT_COLORS),
  role: z
    .enum(PROJECT_MEMBER_ROLES)
    .describe("Role of the authenticated user in this project"),
});

const projectIdParams = z.object({ id: z.uuid() });
const invitationIdParams = z.object({ id: z.uuid() });
const projectInvitationParams = z.object({ id: z.uuid(), invitationId: z.uuid() });
const errorSchema = z.object({ error: z.string() });

type ProjectInvitation = z.infer<typeof projectInvitationSchema>;
type JoinedProject = z.infer<typeof joinedProjectSchema>;

const inviter = alias(users, "inviter");
const invitee = alias(users, "invitee");

function reportDatabaseError(operation: string, error: unknown): void {
  console.error(`Project invitation ${operation} failed:`, error);
}

async function loadInvitations(condition: SQL | undefined): Promise<ProjectInvitation[]> {
  const rows = await db
    .select({
      id: projectInvitations.id,
      project: { id: projects.id, name: projects.name, color: projects.color },
      inviter: { id: inviter.id, username: inviter.username },
      invitee: { id: invitee.id, username: invitee.username },
      status: projectInvitations.status,
      createdAt: projectInvitations.createdAt,
    })
    .from(projectInvitations)
    .innerJoin(projects, eq(projects.id, projectInvitations.projectId))
    .innerJoin(inviter, eq(inviter.id, projectInvitations.inviterId))
    .innerJoin(invitee, eq(invitee.id, projectInvitations.inviteeId))
    .where(condition)
    .orderBy(asc(projectInvitations.createdAt));
  return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
}

async function isMember(projectId: string, userId: string): Promise<boolean> {
  return (await getProjectRole(projectId, userId)) !== null;
}

async function acceptInvitation(
  invitationId: string,
  userId: string,
): Promise<JoinedProject | null> {
  return db.transaction(async (tx) => {
    const [invitation] = await tx
      .select({ projectId: projectInvitations.projectId })
      .from(projectInvitations)
      .where(
        and(
          eq(projectInvitations.id, invitationId),
          eq(projectInvitations.inviteeId, userId),
          eq(projectInvitations.status, "pending"),
        ),
      )
      .limit(1)
      .for("update");
    if (!invitation) {
      return null;
    }

    await tx
      .update(projectInvitations)
      .set({ status: "accepted", respondedAt: new Date() })
      .where(eq(projectInvitations.id, invitationId));
    await tx
      .insert(projectMembers)
      .values({ projectId: invitation.projectId, userId, role: "member" })
      .onConflictDoNothing();

    const [project] = await tx
      .select({
        id: projects.id,
        name: projects.name,
        color: projects.color,
        role: projectMembers.role,
      })
      .from(projects)
      .innerJoin(
        projectMembers,
        and(eq(projectMembers.projectId, projects.id), eq(projectMembers.userId, userId)),
      )
      .where(eq(projects.id, invitation.projectId))
      .limit(1);
    return project ?? null;
  });
}

export const projectInvitationsRoutes = new OpenAPIHono<AuthEnv>();
projectInvitationsRoutes.use("/projects/:id/invitations", authMiddleware);
projectInvitationsRoutes.use("/projects/:id/invitations/*", authMiddleware);
projectInvitationsRoutes.use("/project-invitations", authMiddleware);
projectInvitationsRoutes.use("/project-invitations/*", authMiddleware);

projectInvitationsRoutes.openapi(
  createRoute({
    method: "post",
    path: "/projects/{id}/invitations",
    summary: "Invite a friend to a project",
    description:
      "Only the project owner can invite, and only accepted friends can be invited. The invitee becomes a member after accepting.",
    tags: ["Project Invitations"],
    security: [{ BearerAuth: [] }],
    request: {
      params: projectIdParams,
      body: { content: { "application/json": { schema: createInvitationBody } } },
    },
    responses: {
      201: {
        description: "Invitation created",
        content: { "application/json": { schema: projectInvitationSchema } },
      },
      400: {
        description: "Invalid request, or an invitation to yourself",
        content: {
          "application/json": { schema: z.union([validationErrorSchema, errorSchema]) },
        },
      },
      403: {
        description: "Not the project owner, or the user is not a friend",
        content: { "application/json": { schema: errorSchema } },
      },
      404: {
        description: "Project not found",
        content: { "application/json": { schema: errorSchema } },
      },
      409: {
        description: "User is already a member or already invited",
        content: { "application/json": { schema: errorSchema } },
      },
      500: {
        description: "Could not create invitation",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    const { id } = c.req.valid("param");
    const { userId } = c.req.valid("json");
    const currentUserId = c.get("authenticatedUser").id;
    try {
      const role = await getProjectRole(id, currentUserId);
      if (!role) {
        return c.json({ error: "Project not found" }, 404);
      }
      if (role !== "owner") {
        return c.json({ error: "Only the project owner can invite members" }, 403);
      }
      if (userId === currentUserId) {
        return c.json({ error: "You cannot invite yourself" }, 400);
      }
      if (!(await areFriends(currentUserId, userId))) {
        return c.json({ error: "Only friends can be invited" }, 403);
      }
      if (await isMember(id, userId)) {
        return c.json({ error: "User is already a member" }, 409);
      }

      const [created] = await db
        .insert(projectInvitations)
        .values({ projectId: id, inviterId: currentUserId, inviteeId: userId })
        .returning({ id: projectInvitations.id });
      const [invitation] = await loadInvitations(eq(projectInvitations.id, created!.id));
      return c.json(invitation!, 201);
    } catch (error) {
      if (isUniqueViolation(error, "project_invitations_pending_unique")) {
        return c.json({ error: "User has already been invited" }, 409);
      }

      reportDatabaseError("creation", error);
      return c.json({ error: "Could not create invitation" }, 500);
    }
  },
);

projectInvitationsRoutes.openapi(
  createRoute({
    method: "get",
    path: "/projects/{id}/invitations",
    summary: "List pending invitations of a project",
    tags: ["Project Invitations"],
    security: [{ BearerAuth: [] }],
    request: { params: projectIdParams },
    responses: {
      200: {
        description: "Pending invitations returned, oldest first",
        content: { "application/json": { schema: z.array(projectInvitationSchema) } },
      },
      400: validationErrorResponse,
      404: {
        description: "Project not found",
        content: { "application/json": { schema: errorSchema } },
      },
      500: {
        description: "Could not list invitations",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    const { id } = c.req.valid("param");
    try {
      if (!(await isMember(id, c.get("authenticatedUser").id))) {
        return c.json({ error: "Project not found" }, 404);
      }

      return c.json(
        await loadInvitations(
          and(eq(projectInvitations.projectId, id), eq(projectInvitations.status, "pending")),
        ),
        200,
      );
    } catch (error) {
      reportDatabaseError("listing", error);
      return c.json({ error: "Could not list invitations" }, 500);
    }
  },
);

projectInvitationsRoutes.openapi(
  createRoute({
    method: "delete",
    path: "/projects/{id}/invitations/{invitationId}",
    summary: "Withdraw a pending invitation",
    tags: ["Project Invitations"],
    security: [{ BearerAuth: [] }],
    request: { params: projectInvitationParams },
    responses: {
      204: { description: "Invitation withdrawn" },
      400: validationErrorResponse,
      403: {
        description: "Only the project owner can withdraw invitations",
        content: { "application/json": { schema: errorSchema } },
      },
      404: {
        description: "Project or pending invitation not found",
        content: { "application/json": { schema: errorSchema } },
      },
      500: {
        description: "Could not withdraw invitation",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    const { id, invitationId } = c.req.valid("param");
    try {
      const role = await getProjectRole(id, c.get("authenticatedUser").id);
      if (!role) {
        return c.json({ error: "Project not found" }, 404);
      }
      if (role !== "owner") {
        return c.json({ error: "Only the project owner can withdraw invitations" }, 403);
      }

      const [withdrawn] = await db
        .delete(projectInvitations)
        .where(
          and(
            eq(projectInvitations.id, invitationId),
            eq(projectInvitations.projectId, id),
            eq(projectInvitations.status, "pending"),
          ),
        )
        .returning({ id: projectInvitations.id });
      if (!withdrawn) {
        return c.json({ error: "Invitation not found" }, 404);
      }

      return c.body(null, 204);
    } catch (error) {
      reportDatabaseError("withdrawal", error);
      return c.json({ error: "Could not withdraw invitation" }, 500);
    }
  },
);

projectInvitationsRoutes.openapi(
  createRoute({
    method: "get",
    path: "/project-invitations",
    summary: "List your pending project invitations",
    tags: ["Project Invitations"],
    security: [{ BearerAuth: [] }],
    responses: {
      200: {
        description: "Pending invitations of the authenticated user, oldest first",
        content: { "application/json": { schema: z.array(projectInvitationSchema) } },
      },
      500: {
        description: "Could not list invitations",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    try {
      return c.json(
        await loadInvitations(
          and(
            eq(projectInvitations.inviteeId, c.get("authenticatedUser").id),
            eq(projectInvitations.status, "pending"),
          ),
        ),
        200,
      );
    } catch (error) {
      reportDatabaseError("listing", error);
      return c.json({ error: "Could not list invitations" }, 500);
    }
  },
);

projectInvitationsRoutes.openapi(
  createRoute({
    method: "post",
    path: "/project-invitations/{id}/accept",
    summary: "Accept a project invitation",
    description: "Makes the authenticated user a member of the project and returns the project.",
    tags: ["Project Invitations"],
    security: [{ BearerAuth: [] }],
    request: { params: invitationIdParams },
    responses: {
      200: {
        description: "Invitation accepted",
        content: { "application/json": { schema: joinedProjectSchema } },
      },
      400: validationErrorResponse,
      404: {
        description: "Pending invitation not found",
        content: { "application/json": { schema: errorSchema } },
      },
      500: {
        description: "Could not accept invitation",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    try {
      const project = await acceptInvitation(
        c.req.valid("param").id,
        c.get("authenticatedUser").id,
      );
      if (!project) {
        return c.json({ error: "Invitation not found" }, 404);
      }

      return c.json(project, 200);
    } catch (error) {
      reportDatabaseError("acceptance", error);
      return c.json({ error: "Could not accept invitation" }, 500);
    }
  },
);

projectInvitationsRoutes.openapi(
  createRoute({
    method: "post",
    path: "/project-invitations/{id}/decline",
    summary: "Decline a project invitation",
    tags: ["Project Invitations"],
    security: [{ BearerAuth: [] }],
    request: { params: invitationIdParams },
    responses: {
      204: { description: "Invitation declined" },
      400: validationErrorResponse,
      404: {
        description: "Pending invitation not found",
        content: { "application/json": { schema: errorSchema } },
      },
      500: {
        description: "Could not decline invitation",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    try {
      const [declined] = await db
        .update(projectInvitations)
        .set({ status: "declined", respondedAt: new Date() })
        .where(
          and(
            eq(projectInvitations.id, c.req.valid("param").id),
            eq(projectInvitations.inviteeId, c.get("authenticatedUser").id),
            eq(projectInvitations.status, "pending"),
          ),
        )
        .returning({ id: projectInvitations.id });
      if (!declined) {
        return c.json({ error: "Invitation not found" }, 404);
      }

      return c.body(null, 204);
    } catch (error) {
      reportDatabaseError("decline", error);
      return c.json({ error: "Could not decline invitation" }, 500);
    }
  },
);
