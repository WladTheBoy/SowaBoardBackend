import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { and, asc, eq } from "drizzle-orm";
import { authMiddleware, type AuthEnv } from "../auth";
import { db } from "../db";
import { getProjectRole } from "../db/projectAccess";
import { PROJECT_MEMBER_ROLES, projectMembers, users } from "../db/schema";
import { validationErrorResponse } from "../validation";

const projectMemberSchema = z.object({
  userId: z.uuid(),
  username: z.string(),
  role: z.enum(PROJECT_MEMBER_ROLES),
  joinedAt: z.iso.datetime(),
});

const projectIdParams = z.object({ id: z.uuid() });
const memberParams = z.object({ id: z.uuid(), userId: z.uuid() });
const errorSchema = z.object({ error: z.string() });

function reportDatabaseError(operation: string, error: unknown): void {
  console.error(`Project member ${operation} failed:`, error);
}

export const projectMembersRoutes = new OpenAPIHono<AuthEnv>();
projectMembersRoutes.use("/projects/:id/members", authMiddleware);
projectMembersRoutes.use("/projects/:id/members/*", authMiddleware);

projectMembersRoutes.openapi(
  createRoute({
    method: "get",
    path: "/projects/{id}/members",
    summary: "List project members",
    description: "Owner first, then by join date. Only visible to members of the project.",
    tags: ["Project Members"],
    security: [{ BearerAuth: [] }],
    request: { params: projectIdParams },
    responses: {
      200: {
        description: "Members returned",
        content: { "application/json": { schema: z.array(projectMemberSchema) } },
      },
      400: validationErrorResponse,
      404: {
        description: "Project not found",
        content: { "application/json": { schema: errorSchema } },
      },
      500: {
        description: "Could not list project members",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    const { id } = c.req.valid("param");
    try {
      if (!(await getProjectRole(id, c.get("authenticatedUser").id))) {
        return c.json({ error: "Project not found" }, 404);
      }

      const members = await db
        .select({
          userId: projectMembers.userId,
          username: users.username,
          role: projectMembers.role,
          joinedAt: projectMembers.joinedAt,
        })
        .from(projectMembers)
        .innerJoin(users, and(eq(users.id, projectMembers.userId), eq(users.isDeleted, false)))
        .where(eq(projectMembers.projectId, id))
        .orderBy(asc(projectMembers.role), asc(projectMembers.joinedAt));

      return c.json(
        members.map((member) => ({ ...member, joinedAt: member.joinedAt.toISOString() })),
        200,
      );
    } catch (error) {
      reportDatabaseError("listing", error);
      return c.json({ error: "Could not list project members" }, 500);
    }
  },
);

projectMembersRoutes.openapi(
  createRoute({
    method: "delete",
    path: "/projects/{id}/members/{userId}",
    summary: "Remove a project member or leave a project",
    description:
      "The owner can remove any member. A member can only remove themselves, which leaves the project. The owner cannot leave.",
    tags: ["Project Members"],
    security: [{ BearerAuth: [] }],
    request: { params: memberParams },
    responses: {
      204: { description: "Member removed" },
      400: validationErrorResponse,
      403: {
        description: "Only the project owner can remove other members",
        content: { "application/json": { schema: errorSchema } },
      },
      404: {
        description: "Project or member not found",
        content: { "application/json": { schema: errorSchema } },
      },
      409: {
        description: "The project owner cannot leave the project",
        content: { "application/json": { schema: errorSchema } },
      },
      500: {
        description: "Could not remove project member",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    const { id, userId } = c.req.valid("param");
    const currentUserId = c.get("authenticatedUser").id;
    try {
      const role = await getProjectRole(id, currentUserId);
      if (!role) {
        return c.json({ error: "Project not found" }, 404);
      }
      if (userId === currentUserId && role === "owner") {
        return c.json({ error: "The project owner cannot leave the project" }, 409);
      }
      if (userId !== currentUserId && role !== "owner") {
        return c.json({ error: "Only the project owner can remove other members" }, 403);
      }

      const [removed] = await db
        .delete(projectMembers)
        .where(
          and(
            eq(projectMembers.projectId, id),
            eq(projectMembers.userId, userId),
            eq(projectMembers.role, "member"),
          ),
        )
        .returning({ userId: projectMembers.userId });
      if (!removed) {
        return c.json({ error: "Member not found" }, 404);
      }

      return c.body(null, 204);
    } catch (error) {
      reportDatabaseError("removal", error);
      return c.json({ error: "Could not remove project member" }, 500);
    }
  },
);
