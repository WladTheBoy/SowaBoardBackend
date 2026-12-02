import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { and, eq } from "drizzle-orm";
import { authMiddleware, type AuthEnv } from "../auth";
import { db } from "../db";
import { getProjectRole } from "../db/projectAccess";
import {
  PROJECT_COLORS,
  PROJECT_MEMBER_ROLES,
  projectInvitations,
  projectMembers,
  projects,
} from "../db/schema";
import { validationErrorResponse } from "../validation";

export const projectSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  color: z.enum(PROJECT_COLORS),
  role: z
    .enum(PROJECT_MEMBER_ROLES)
    .describe("Role of the authenticated user in this project"),
});

const projectInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  color: z.enum(PROJECT_COLORS),
});

const projectIdParams = z.object({ id: z.uuid() });
const errorSchema = z.object({ error: z.string() });
const projectFields = {
  id: projects.id,
  name: projects.name,
  color: projects.color,
};
const memberProjectFields = { ...projectFields, role: projectMembers.role };

function isReferencedProject(error: unknown): boolean {
  let current = error;
  while (typeof current === "object" && current !== null) {
    if ("code" in current && current.code === "23503") {
      return true;
    }
    current = "cause" in current ? current.cause : null;
  }
  return false;
}

function reportDatabaseError(operation: string, error: unknown): void {
  console.error(`Project ${operation} failed:`, error);
}

export const projectsRoutes = new OpenAPIHono<AuthEnv>();
projectsRoutes.use("/projects", authMiddleware);
projectsRoutes.use("/projects/*", authMiddleware);

projectsRoutes.openapi(
  createRoute({
    method: "post",
    path: "/projects",
    summary: "Create a project",
    tags: ["Projects"],
    security: [{ BearerAuth: [] }],
    request: {
      body: {
        content: {
          "application/json": { schema: projectInputSchema },
        },
      },
    },
    responses: {
      201: {
        description: "Project created",
        content: { "application/json": { schema: projectSchema } },
      },
      400: validationErrorResponse,
      500: {
        description: "Could not create project",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    const userId = c.get("authenticatedUser").id;
    try {
      const project = await db.transaction(async (tx) => {
        const [created] = await tx
          .insert(projects)
          .values(c.req.valid("json"))
          .returning(projectFields);
        await tx
          .insert(projectMembers)
          .values({ projectId: created!.id, userId, role: "owner" });
        return { ...created!, role: "owner" as const };
      });
      return c.json(project, 201);
    } catch (error) {
      reportDatabaseError("creation", error);
      return c.json({ error: "Could not create project" }, 500);
    }
  },
);

projectsRoutes.openapi(
  createRoute({
    method: "get",
    path: "/projects",
    summary: "List projects",
    tags: ["Projects"],
    security: [{ BearerAuth: [] }],
    responses: {
      200: {
        description: "Projects returned",
        content: { "application/json": { schema: z.array(projectSchema) } },
      },
      500: {
        description: "Could not list projects",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    try {
      return c.json(
        await db
          .select(memberProjectFields)
          .from(projects)
          .innerJoin(
            projectMembers,
            and(
              eq(projectMembers.projectId, projects.id),
              eq(projectMembers.userId, c.get("authenticatedUser").id),
            ),
          ),
        200,
      );
    } catch (error) {
      reportDatabaseError("listing", error);
      return c.json({ error: "Could not list projects" }, 500);
    }
  },
);

projectsRoutes.openapi(
  createRoute({
    method: "get",
    path: "/projects/{id}",
    summary: "Get a project",
    tags: ["Projects"],
    security: [{ BearerAuth: [] }],
    request: { params: projectIdParams },
    responses: {
      200: {
        description: "Project returned",
        content: { "application/json": { schema: projectSchema } },
      },
      400: validationErrorResponse,
      404: {
        description: "Project not found",
        content: { "application/json": { schema: errorSchema } },
      },
      500: {
        description: "Could not get project",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    try {
      const [project] = await db
        .select(memberProjectFields)
        .from(projects)
        .innerJoin(
          projectMembers,
          and(
            eq(projectMembers.projectId, projects.id),
            eq(projectMembers.userId, c.get("authenticatedUser").id),
          ),
        )
        .where(eq(projects.id, c.req.valid("param").id))
        .limit(1);
      if (!project) {
        return c.json({ error: "Project not found" }, 404);
      }

      return c.json(project, 200);
    } catch (error) {
      reportDatabaseError("lookup", error);
      return c.json({ error: "Could not get project" }, 500);
    }
  },
);

projectsRoutes.openapi(
  createRoute({
    method: "patch",
    path: "/projects/{id}",
    summary: "Update a project",
    tags: ["Projects"],
    security: [{ BearerAuth: [] }],
    request: {
      params: projectIdParams,
      body: {
        content: {
          "application/json": {
            schema: projectInputSchema
              .partial()
              .refine((body) => Object.keys(body).length > 0),
          },
        },
      },
    },
    responses: {
      200: {
        description: "Project updated",
        content: { "application/json": { schema: projectSchema } },
      },
      400: validationErrorResponse,
      404: {
        description: "Project not found",
        content: { "application/json": { schema: errorSchema } },
      },
      500: {
        description: "Could not update project",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    const { id } = c.req.valid("param");
    try {
      const role = await getProjectRole(id, c.get("authenticatedUser").id);
      if (!role) {
        return c.json({ error: "Project not found" }, 404);
      }

      const [project] = await db
        .update(projects)
        .set(c.req.valid("json"))
        .where(eq(projects.id, id))
        .returning(projectFields);
      if (!project) {
        return c.json({ error: "Project not found" }, 404);
      }

      return c.json({ ...project, role }, 200);
    } catch (error) {
      reportDatabaseError("update", error);
      return c.json({ error: "Could not update project" }, 500);
    }
  },
);

projectsRoutes.openapi(
  createRoute({
    method: "delete",
    path: "/projects/{id}",
    summary: "Delete a project",
    tags: ["Projects"],
    security: [{ BearerAuth: [] }],
    request: { params: projectIdParams },
    responses: {
      204: { description: "Project deleted" },
      400: validationErrorResponse,
      403: {
        description: "Only the project owner can delete the project",
        content: { "application/json": { schema: errorSchema } },
      },
      404: {
        description: "Project not found",
        content: { "application/json": { schema: errorSchema } },
      },
      409: {
        description: "Project still has tickets or pages",
        content: { "application/json": { schema: errorSchema } },
      },
      500: {
        description: "Could not delete project",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    const { id } = c.req.valid("param");
    try {
      const role = await getProjectRole(id, c.get("authenticatedUser").id);
      if (!role) {
        return c.json({ error: "Project not found" }, 404);
      }
      if (role !== "owner") {
        return c.json({ error: "Only the project owner can delete the project" }, 403);
      }

      const deleted = await db.transaction(async (tx) => {
        await tx.delete(projectInvitations).where(eq(projectInvitations.projectId, id));
        await tx.delete(projectMembers).where(eq(projectMembers.projectId, id));
        const [project] = await tx
          .delete(projects)
          .where(eq(projects.id, id))
          .returning({ id: projects.id });
        return project !== undefined;
      });
      if (!deleted) {
        return c.json({ error: "Project not found" }, 404);
      }

      return c.body(null, 204);
    } catch (error) {
      if (isReferencedProject(error)) {
        return c.json({ error: "Project still has tickets or pages" }, 409);
      }

      reportDatabaseError("deletion", error);
      return c.json({ error: "Could not delete project" }, 500);
    }
  },
);
