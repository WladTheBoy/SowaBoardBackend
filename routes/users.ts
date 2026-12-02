import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { and, eq } from "drizzle-orm";
import { authMiddleware, type AuthEnv } from "../auth";
import { db } from "../db";
import { isEmailConflict, isUsernameConflict } from "../db/errors";
import { USER_ROLES, users, type UserRole } from "../db/schema";
import { createDatabaseErrorReporter, errorSchema } from "../responses";
import { validationErrorResponse } from "../validation";

const roleSchema = z.enum(USER_ROLES);

const userSchema = z.object({
  id: z.uuid(),
  username: z.string(),
  email: z
    .email()
    .nullable()
    .describe(
      "Only visible for your own account or to admins, otherwise null. Also null for accounts created before email was required.",
    ),
  role: roleSchema,
  isDeleted: z.boolean(),
  themeColor: z.string().describe("Background color as #rrggbb"),
  accentColor: z.string().describe("Accent color as #rrggbb"),
});

export const userSummarySchema = z.object({
  id: z.uuid(),
  username: z.string(),
});

export const usernameSchema = z.string().trim().min(3).max(50);
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email())
  .openapi({ format: "email", description: "Stored lowercase" });
export const passwordSchema = z.string().min(8).max(128);
export const hexColorSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^#[0-9a-f]{6}$/, "Must be a hex color like #1a2b3c")
  .openapi({ example: "#213b59", description: "Hex color as #rrggbb, stored lowercase" });
const userIdParams = z.object({ id: z.uuid() });

const userFields = {
  id: users.id,
  username: users.username,
  email: users.email,
  role: users.role,
  isDeleted: users.isDeleted,
  themeColor: users.themeColor,
  accentColor: users.accentColor,
};

type AuthenticatedUser = AuthEnv["Variables"]["authenticatedUser"];

function canManageUser(actor: AuthenticatedUser, targetId: string): boolean {
  return actor.id === targetId || actor.role === "admin";
}

function hideForeignEmail<T extends { id: string; email: string | null }>(
  actor: AuthenticatedUser,
  user: T,
): T {
  return canManageUser(actor, user.id) ? user : { ...user, email: null };
}

const reportDatabaseError = createDatabaseErrorReporter("User");

export const usersRoutes = new OpenAPIHono<AuthEnv>();
usersRoutes.use("/users", authMiddleware);
usersRoutes.use("/users/*", authMiddleware);

usersRoutes.openapi(
  createRoute({
    method: "post",
    path: "/users",
    summary: "Create a user",
    description: "Admin only. Public sign-up uses POST /auth/register.",
    tags: ["Users"],
    security: [{ BearerAuth: [] }],
    request: {
      body: {
        content: {
          "application/json": {
            schema: z.object({
              username: usernameSchema,
              email: emailSchema,
              password: passwordSchema,
              role: roleSchema.default("user"),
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
      400: validationErrorResponse,
      403: {
        description: "Only admins can create users",
        content: { "application/json": { schema: errorSchema } },
      },
      409: {
        description: "Username or email already exists",
        content: { "application/json": { schema: errorSchema } },
      },
      500: {
        description: "Could not create user",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    const { username, email, password, role } = c.req.valid("json");
    if (c.get("authenticatedUser").role !== "admin") {
      return c.json({ error: "Forbidden" }, 403);
    }

    try {
      const [user] = await db
        .insert(users)
        .values({ username, email, password: await Bun.password.hash(password), role })
        .returning(userFields);

      return c.json(user!, 201);
    } catch (error) {
      if (isUsernameConflict(error)) {
        return c.json({ error: "Username already exists" }, 409);
      }
      if (isEmailConflict(error)) {
        return c.json({ error: "Email already exists" }, 409);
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
        .select(userFields)
        .from(users)
        .where(eq(users.isDeleted, false));
      const actor = c.get("authenticatedUser");
      return c.json(
        result.map((user) => hideForeignEmail(actor, user)),
        200,
      );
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
      400: validationErrorResponse,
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
        .select(userFields)
        .from(users)
        .where(and(eq(users.id, id), eq(users.isDeleted, false)))
        .limit(1);

      if (!user) {
        return c.json({ error: "User not found" }, 404);
      }

      return c.json(hideForeignEmail(c.get("authenticatedUser"), user), 200);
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
    description:
      "Users can update their own account. Admins can update any account and set roles, but not their own role.",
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
                email: emailSchema.optional(),
                password: passwordSchema.optional(),
                role: roleSchema.optional(),
                themeColor: hexColorSchema.optional(),
                accentColor: hexColorSchema.optional(),
              })
              .refine(
                (body) =>
                  body.username !== undefined ||
                  body.email !== undefined ||
                  body.password !== undefined ||
                  body.role !== undefined ||
                  body.themeColor !== undefined ||
                  body.accentColor !== undefined,
              ),
          },
        },
      },
    },
    responses: {
      200: {
        description: "User updated",
        content: { "application/json": { schema: userSchema } },
      },
      400: validationErrorResponse,
      403: {
        description: "Not allowed to update this account or to change roles",
        content: { "application/json": { schema: errorSchema } },
      },
      404: {
        description: "User not found",
        content: { "application/json": { schema: errorSchema } },
      },
      409: {
        description:
          "Username or email already exists, or an admin tried to change their own role",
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
    const actor = c.get("authenticatedUser");
    if (!canManageUser(actor, id)) {
      return c.json({ error: "Forbidden" }, 403);
    }
    if (body.role !== undefined && actor.role !== "admin") {
      return c.json({ error: "Forbidden" }, 403);
    }
    // Admins cannot demote themselves, so at least one admin always remains.
    if (body.role !== undefined && actor.id === id && body.role !== actor.role) {
      return c.json({ error: "Admins cannot change their own role" }, 409);
    }

    try {
      const changes: {
        username?: string;
        email?: string;
        password?: string;
        role?: UserRole;
        themeColor?: string;
        accentColor?: string;
      } = {};
      if (body.username !== undefined) changes.username = body.username;
      if (body.email !== undefined) changes.email = body.email;
      if (body.password !== undefined) {
        changes.password = await Bun.password.hash(body.password);
      }
      if (body.role !== undefined) changes.role = body.role;
      if (body.themeColor !== undefined) changes.themeColor = body.themeColor;
      if (body.accentColor !== undefined) changes.accentColor = body.accentColor;

      const [user] = await db
        .update(users)
        .set(changes)
        .where(and(eq(users.id, id), eq(users.isDeleted, false)))
        .returning(userFields);

      if (!user) {
        return c.json({ error: "User not found" }, 404);
      }

      return c.json(user, 200);
    } catch (error) {
      if (isUsernameConflict(error)) {
        return c.json({ error: "Username already exists" }, 409);
      }
      if (isEmailConflict(error)) {
        return c.json({ error: "Email already exists" }, 409);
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
    description:
      "Users can delete their own account. Admins can delete any account except their own.",
    tags: ["Users"],
    security: [{ BearerAuth: [] }],
    request: { params: userIdParams },
    responses: {
      204: { description: "User deleted" },
      400: validationErrorResponse,
      403: {
        description: "Not allowed to delete this account",
        content: { "application/json": { schema: errorSchema } },
      },
      404: {
        description: "User not found",
        content: { "application/json": { schema: errorSchema } },
      },
      409: {
        description: "Admins cannot delete their own account",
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
    const actor = c.get("authenticatedUser");
    if (!canManageUser(actor, id)) {
      return c.json({ error: "Forbidden" }, 403);
    }
    // Same invariant as in PATCH: an admin can only be removed by another admin.
    if (actor.role === "admin" && actor.id === id) {
      return c.json({ error: "Admins cannot delete their own account" }, 409);
    }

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
