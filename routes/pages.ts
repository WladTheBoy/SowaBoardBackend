import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { and, eq, exists } from "drizzle-orm";
import { authMiddleware, type AuthEnv } from "../auth";
import { db } from "../db";
import { pages, projects } from "../db/schema";
import { validationErrorResponse, validationErrorSchema } from "../validation";

const pageSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  title: z.string(),
  content: z.string().nullable(),
  icon: z.string().nullable(),
  parentId: z.uuid().nullable(),
  order: z.number().int(),
  createdById: z.uuid(),
  updatedById: z.uuid().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

const pageCreateSchema = z.object({
  projectId: z.uuid(),
  title: z.string().trim().min(1).max(200).optional(),
  content: z.string().nullable().optional(),
  icon: z.string().max(100).nullable().optional(),
  parentId: z.uuid().nullable().optional(),
  order: z.number().int().default(0),
});

const pageUpdateSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    content: z.string().nullable().optional(),
    icon: z.string().max(100).nullable().optional(),
    parentId: z.uuid().nullable().optional(),
    order: z.number().int().optional(),
  })
  .refine((body) => Object.keys(body).length > 0);

const pageIdParams = z.object({ id: z.uuid() });
const listPagesQuery = z.object({ projectId: z.uuid().optional() });
const errorSchema = z.object({ error: z.string() });

const pageFields = {
  id: pages.id,
  projectId: pages.projectId,
  title: pages.title,
  content: pages.content,
  icon: pages.icon,
  parentId: pages.parentId,
  order: pages.order,
  createdById: pages.createdById,
  updatedById: pages.updatedById,
  createdAt: pages.createdAt,
  updatedAt: pages.updatedAt,
};

function reportDatabaseError(operation: string, error: unknown): void {
  console.error(`Page ${operation} failed:`, error);
}

function pageOwnedByUser(userId: string) {
  return exists(
    db
      .select({ id: projects.id })
      .from(projects)
      .where(and(eq(projects.id, pages.projectId), eq(projects.userId, userId))),
  );
}

async function projectBelongsToUser(projectId: string, userId: string): Promise<boolean> {
  const [project] = await db
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.userId, userId)))
    .limit(1);
  return project !== undefined;
}

async function parentBelongsToProject(
  parentId: string,
  projectId: string,
): Promise<boolean> {
  const [parent] = await db
    .select({ id: pages.id })
    .from(pages)
    .where(and(eq(pages.id, parentId), eq(pages.projectId, projectId)))
    .limit(1);
  return parent !== undefined;
}

async function parentWouldCreateCycle(
  pageId: string,
  parentId: string,
  projectId: string,
): Promise<boolean> {
  const visited = new Set<string>();
  let currentId: string | null = parentId;

  while (currentId !== null) {
    if (currentId === pageId || visited.has(currentId)) {
      return true;
    }
    visited.add(currentId);

    const [parent] = await db
      .select({ parentId: pages.parentId })
      .from(pages)
      .where(and(eq(pages.id, currentId), eq(pages.projectId, projectId)))
      .limit(1);

    if (!parent) {
      return true;
    }
    currentId = parent.parentId;
  }

  return false;
}

export const pagesRoutes = new OpenAPIHono<AuthEnv>();
pagesRoutes.use("/pages", authMiddleware);
pagesRoutes.use("/pages/*", authMiddleware);

pagesRoutes.openapi(
  createRoute({
    method: "post",
    path: "/pages",
    summary: "Create a page",
    tags: ["Pages"],
    security: [{ BearerAuth: [] }],
    request: {
      body: {
        content: { "application/json": { schema: pageCreateSchema } },
      },
    },
    responses: {
      201: {
        description: "Page created",
        content: { "application/json": { schema: pageSchema } },
      },
      400: validationErrorResponse,
      404: {
        description: "Project or parent page not found",
        content: { "application/json": { schema: errorSchema } },
      },
      500: {
        description: "Could not create page",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    const input = c.req.valid("json");
    const userId = c.get("authenticatedUser").id;
    try {
      if (!(await projectBelongsToUser(input.projectId, userId))) {
        return c.json({ error: "Project not found" }, 404);
      }

      if (
        input.parentId &&
        !(await parentBelongsToProject(input.parentId, input.projectId))
      ) {
        return c.json({ error: "Parent page not found in this project" }, 404);
      }

      const [page] = await db
        .insert(pages)
        .values({
          ...input,
          createdById: userId,
          updatedById: userId,
        })
        .returning(pageFields);
      return c.json(page!, 201);
    } catch (error) {
      reportDatabaseError("creation", error);
      return c.json({ error: "Could not create page" }, 500);
    }
  },
);

pagesRoutes.openapi(
  createRoute({
    method: "get",
    path: "/pages",
    summary: "List pages",
    tags: ["Pages"],
    security: [{ BearerAuth: [] }],
    request: { query: listPagesQuery },
    responses: {
      200: {
        description: "Pages returned",
        content: { "application/json": { schema: z.array(pageSchema) } },
      },
      400: validationErrorResponse,
      500: {
        description: "Could not list pages",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    const { projectId } = c.req.valid("query");
    const userId = c.get("authenticatedUser").id;
    try {
      const conditions = [pageOwnedByUser(userId)];
      if (projectId) conditions.push(eq(pages.projectId, projectId));

      const result = await db
        .select(pageFields)
        .from(pages)
        .where(and(...conditions))
        .orderBy(pages.order, pages.createdAt);
      return c.json(result, 200);
    } catch (error) {
      reportDatabaseError("listing", error);
      return c.json({ error: "Could not list pages" }, 500);
    }
  },
);

pagesRoutes.openapi(
  createRoute({
    method: "get",
    path: "/pages/{id}",
    summary: "Get a page",
    tags: ["Pages"],
    security: [{ BearerAuth: [] }],
    request: { params: pageIdParams },
    responses: {
      200: {
        description: "Page returned",
        content: { "application/json": { schema: pageSchema } },
      },
      400: validationErrorResponse,
      404: {
        description: "Page not found",
        content: { "application/json": { schema: errorSchema } },
      },
      500: {
        description: "Could not get page",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    try {
      const [page] = await db
        .select(pageFields)
        .from(pages)
        .where(
          and(
            eq(pages.id, c.req.valid("param").id),
            pageOwnedByUser(c.get("authenticatedUser").id),
          ),
        )
        .limit(1);
      if (!page) {
        return c.json({ error: "Page not found" }, 404);
      }

      return c.json(page, 200);
    } catch (error) {
      reportDatabaseError("lookup", error);
      return c.json({ error: "Could not get page" }, 500);
    }
  },
);

pagesRoutes.openapi(
  createRoute({
    method: "patch",
    path: "/pages/{id}",
    summary: "Update a page",
    tags: ["Pages"],
    security: [{ BearerAuth: [] }],
    request: {
      params: pageIdParams,
      body: {
        content: { "application/json": { schema: pageUpdateSchema } },
      },
    },
    responses: {
      200: {
        description: "Page updated",
        content: { "application/json": { schema: pageSchema } },
      },
      400: {
        description: "Invalid request, or parent page would create a cycle",
        content: {
          "application/json": {
            schema: z.union([validationErrorSchema, errorSchema]),
          },
        },
      },
      404: {
        description: "Page or parent page not found",
        content: { "application/json": { schema: errorSchema } },
      },
      500: {
        description: "Could not update page",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    const { id } = c.req.valid("param");
    const changes = c.req.valid("json");
    const userId = c.get("authenticatedUser").id;
    try {
      const [currentPage] = await db
        .select({ id: pages.id, projectId: pages.projectId })
        .from(pages)
        .where(and(eq(pages.id, id), pageOwnedByUser(userId)))
        .limit(1);
      if (!currentPage) {
        return c.json({ error: "Page not found" }, 404);
      }

      if (changes.parentId) {
        if (!(await parentBelongsToProject(changes.parentId, currentPage.projectId))) {
          return c.json({ error: "Parent page not found in this project" }, 404);
        }
        if (
          await parentWouldCreateCycle(id, changes.parentId, currentPage.projectId)
        ) {
          return c.json({ error: "Parent page would create a cycle" }, 400);
        }
      }

      const [page] = await db
        .update(pages)
        .set({
          ...changes,
          updatedById: userId,
          updatedAt: new Date(),
        })
        .where(and(eq(pages.id, id), pageOwnedByUser(userId)))
        .returning(pageFields);
      if (!page) {
        return c.json({ error: "Page not found" }, 404);
      }

      return c.json(page, 200);
    } catch (error) {
      reportDatabaseError("update", error);
      return c.json({ error: "Could not update page" }, 500);
    }
  },
);

pagesRoutes.openapi(
  createRoute({
    method: "delete",
    path: "/pages/{id}",
    summary: "Delete a page",
    tags: ["Pages"],
    security: [{ BearerAuth: [] }],
    request: { params: pageIdParams },
    responses: {
      204: { description: "Page deleted" },
      400: validationErrorResponse,
      404: {
        description: "Page not found",
        content: { "application/json": { schema: errorSchema } },
      },
      409: {
        description: "Page has child pages",
        content: { "application/json": { schema: errorSchema } },
      },
      500: {
        description: "Could not delete page",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    const { id } = c.req.valid("param");
    const userId = c.get("authenticatedUser").id;
    try {
      const [page] = await db
        .select({ id: pages.id })
        .from(pages)
        .where(and(eq(pages.id, id), pageOwnedByUser(userId)))
        .limit(1);
      if (!page) {
        return c.json({ error: "Page not found" }, 404);
      }

      const [child] = await db
        .select({ id: pages.id })
        .from(pages)
        .where(eq(pages.parentId, id))
        .limit(1);
      if (child) {
        return c.json({ error: "Page has child pages" }, 409);
      }

      await db.delete(pages).where(eq(pages.id, id));
      return c.body(null, 204);
    } catch (error) {
      reportDatabaseError("deletion", error);
      return c.json({ error: "Could not delete page" }, 500);
    }
  },
);
