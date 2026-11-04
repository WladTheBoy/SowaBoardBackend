import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { and, eq } from "drizzle-orm";
import { authMiddleware, type AuthEnv } from "../auth";
import { db } from "../db";
import { users } from "../db/schema";

const userSchema = z.object({
  id: z.uuid(),
  username: z.string(),
  isDeleted: z.boolean(),
});

const errorSchema = z.object({
  error: z.string(),
});

const usernameSchema = z.string().trim().min(3).max(50);
const passwordSchema = z.string().min(8).max(128);
const userIdParams = z.object({ id: z.uuid() });

function isUsernameConflict(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "23505" &&
    "constraint" in error &&
    error.constraint === "users_username_unique"
  );
}

function reportDatabaseError(operation: string, error: unknown): void {
  console.error(`User ${operation} failed:`, error);
}

export const usersRoutes = new OpenAPIHono<AuthEnv>();
usersRoutes.use("/users", authMiddleware);
usersRoutes.use("/users/*", authMiddleware);

usersRoutes.openapi(
  createRoute({
    method: "post",
    path: "/users",
    summary: "Create a user",
    tags: ["Users"],
    security: [{ BearerAuth: [] }],
    request: {
      body: {
        content: {
          "application/json": {
            schema: z.object({
              username: usernameSchema,
              password: passwordSchema,
            }),
          },
        },
      },
    },
    responses: {
      201: {
        description: "User created",
        content: { "application/json": { schema: userSchema } },
      },
      409: {
        description: "Username already exists",
        content: { "application/json": { schema: errorSchema } },
      },
      500: {
        description: "Could not create user",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    const { username, password } = c.req.valid("json");
    try {
      const [user] = await db
        .insert(users)
        .values({ username, password: await Bun.password.hash(password) })
        .returning({
          id: users.id,
          username: users.username,
          isDeleted: users.isDeleted,
        });

      return c.json(user!, 201);
    } catch (error) {
      if (isUsernameConflict(error)) {
        return c.json({ error: "Username already exists" }, 409);
      }

      reportDatabaseError("creation", error);
      return c.json({ error: "Could not create user" }, 500);
    }
  },
);

usersRoutes.openapi(
  createRoute({
    method: "get",
    path: "/users",
    summary: "List users",
    tags: ["Users"],
    security: [{ BearerAuth: [] }],
    responses: {
      200: {
        description: "Users returned",
        content: {
          "application/json": { schema: z.array(userSchema) },
        },
      },
      500: {
        description: "Could not list users",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    try {
      const result = await db
        .select({
          id: users.id,
          username: users.username,
          isDeleted: users.isDeleted,
        })
        .from(users)
        .where(eq(users.isDeleted, false));
      return c.json(result, 200);
    } catch (error) {
      reportDatabaseError("listing", error);
      return c.json({ error: "Could not list users" }, 500);
    }
  },
);

usersRoutes.openapi(
  createRoute({
    method: "get",
    path: "/users/{id}",
    summary: "Get a user",
    tags: ["Users"],
    security: [{ BearerAuth: [] }],
    request: { params: userIdParams },
    responses: {
      200: {
        description: "User returned",
        content: { "application/json": { schema: userSchema } },
      },
      404: {
        description: "User not found",
        content: { "application/json": { schema: errorSchema } },
      },
      500: {
        description: "Could not get user",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    const { id } = c.req.valid("param");
    try {
      const [user] = await db
        .select({
          id: users.id,
          username: users.username,
          isDeleted: users.isDeleted,
        })
        .from(users)
        .where(and(eq(users.id, id), eq(users.isDeleted, false)))
        .limit(1);

      if (!user) {
        return c.json({ error: "User not found" }, 404);
      }

      return c.json(user, 200);
    } catch (error) {
      reportDatabaseError("lookup", error);
      return c.json({ error: "Could not get user" }, 500);
    }
  },
);

usersRoutes.openapi(
  createRoute({
    method: "patch",
    path: "/users/{id}",
    summary: "Update a user",
    tags: ["Users"],
    security: [{ BearerAuth: [] }],
    request: {
      params: userIdParams,
      body: {
        content: {
          "application/json": {
            schema: z
              .object({
                username: usernameSchema.optional(),
                password: passwordSchema.optional(),
              })
              .refine((body) => body.username !== undefined || body.password !== undefined),
          },
        },
      },
    },
    responses: {
      200: {
        description: "User updated",
        content: { "application/json": { schema: userSchema } },
      },
      404: {
        description: "User not found",
        content: { "application/json": { schema: errorSchema } },
      },
      409: {
        description: "Username already exists",
        content: { "application/json": { schema: errorSchema } },
      },
      500: {
        description: "Could not update user",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");
    try {
      const changes: { username?: string; password?: string } = {};
      if (body.username !== undefined) changes.username = body.username;
      if (body.password !== undefined) {
        changes.password = await Bun.password.hash(body.password);
      }

      const [user] = await db
        .update(users)
        .set(changes)
        .where(and(eq(users.id, id), eq(users.isDeleted, false)))
        .returning({
          id: users.id,
          username: users.username,
          isDeleted: users.isDeleted,
        });

      if (!user) {
        return c.json({ error: "User not found" }, 404);
      }

      return c.json(user, 200);
    } catch (error) {
      if (isUsernameConflict(error)) {
        return c.json({ error: "Username already exists" }, 409);
      }

      reportDatabaseError("update", error);
      return c.json({ error: "Could not update user" }, 500);
    }
  },
);

usersRoutes.openapi(
  createRoute({
    method: "delete",
    path: "/users/{id}",
    summary: "Delete a user",
    tags: ["Users"],
    security: [{ BearerAuth: [] }],
    request: { params: userIdParams },
    responses: {
      204: { description: "User deleted" },
      404: {
        description: "User not found",
        content: { "application/json": { schema: errorSchema } },
      },
      500: {
        description: "Could not delete user",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    const { id } = c.req.valid("param");
    try {
      const [user] = await db
        .update(users)
        .set({ isDeleted: true })
        .where(and(eq(users.id, id), eq(users.isDeleted, false)))
        .returning({ id: users.id });

      if (!user) {
        return c.json({ error: "User not found" }, 404);
      }

      return c.body(null, 204);
    } catch (error) {
      reportDatabaseError("deletion", error);
      return c.json({ error: "Could not delete user" }, 500);
    }
  },
);
