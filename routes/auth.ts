import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { and, eq } from "drizzle-orm";
import {
  accessTokenLifetimeSeconds,
  authMiddleware,
  createAccessToken,
  type AuthEnv,
} from "../auth";
import { db } from "../db";
import { users } from "../db/schema";

const usernameSchema = z.string().trim().min(3).max(50);
const passwordSchema = z.string().min(8).max(128);
const errorSchema = z.object({ error: z.string() });
const userSchema = z.object({ id: z.uuid(), username: z.string() });
const authResponseSchema = z.object({
  accessToken: z.string(),
  tokenType: z.literal("Bearer"),
  expiresIn: z.number(),
  user: userSchema,
});

function isUsernameConflict(error: unknown): boolean {
  let current = error;
  while (typeof current === "object" && current !== null) {
    if (
      "code" in current &&
      current.code === "23505" &&
      "constraint" in current &&
      current.constraint === "users_username_unique"
    ) {
      return true;
    }
    current = "cause" in current ? current.cause : null;
  }
  return false;
}

function reportDatabaseError(operation: string, error: unknown): void {
  console.error(`Authentication ${operation} failed:`, error);
}

export const authRoutes = new OpenAPIHono<AuthEnv>();

authRoutes.openapi(
  createRoute({
    method: "post",
    path: "/auth/register",
    summary: "Register a user",
    tags: ["Auth"],
    request: {
      body: {
        content: {
          "application/json": {
            schema: z.object({ username: usernameSchema, password: passwordSchema }),
          },
        },
      },
    },
    responses: {
      201: {
        description: "User registered and access token issued",
        content: { "application/json": { schema: authResponseSchema } },
      },
      409: {
        description: "Username already exists",
        content: { "application/json": { schema: errorSchema } },
      },
      500: {
        description: "Could not register user",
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
        .returning({ id: users.id, username: users.username });

      const accessToken = await createAccessToken(user!);
      return c.json(
        {
          accessToken,
          tokenType: "Bearer" as const,
          expiresIn: accessTokenLifetimeSeconds,
          user: user!,
        },
        201,
      );
    } catch (error) {
      if (isUsernameConflict(error)) {
        return c.json({ error: "Username already exists" }, 409);
      }

      reportDatabaseError("registration", error);
      return c.json({ error: "Could not register user" }, 500);
    }
  },
);

authRoutes.openapi(
  createRoute({
    method: "post",
    path: "/auth/login",
    summary: "Log in",
    tags: ["Auth"],
    request: {
      body: {
        content: {
          "application/json": {
            schema: z.object({ username: usernameSchema, password: passwordSchema }),
          },
        },
      },
    },
    responses: {
      200: {
        description: "Login successful",
        content: { "application/json": { schema: authResponseSchema } },
      },
      401: {
        description: "Invalid username or password",
        content: { "application/json": { schema: errorSchema } },
      },
      500: {
        description: "Could not log in",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    const { username, password } = c.req.valid("json");
    try {
      const [user] = await db
        .select({ id: users.id, username: users.username, password: users.password })
        .from(users)
        .where(and(eq(users.username, username), eq(users.isDeleted, false)))
        .limit(1);

      if (!user || !(await Bun.password.verify(password, user.password))) {
        return c.json({ error: "Invalid username or password" }, 401);
      }

      const accessToken = await createAccessToken(user);
      return c.json(
        {
          accessToken,
          tokenType: "Bearer" as const,
          expiresIn: accessTokenLifetimeSeconds,
          user: { id: user.id, username: user.username },
        },
        200,
      );
    } catch (error) {
      reportDatabaseError("login", error);
      return c.json({ error: "Could not log in" }, 500);
    }
  },
);

authRoutes.use("/auth/me", authMiddleware);
authRoutes.openapi(
  createRoute({
    method: "get",
    path: "/auth/me",
    summary: "Get the authenticated user",
    tags: ["Auth"],
    security: [{ BearerAuth: [] }],
    responses: {
      200: {
        description: "Authenticated user returned",
        content: { "application/json": { schema: userSchema } },
      },
      401: {
        description: "Missing, expired, or invalid JWT",
        content: { "application/json": { schema: errorSchema } },
      },
      503: {
        description: "Authentication unavailable",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  (c) => c.json(c.get("authenticatedUser"), 200),
);
