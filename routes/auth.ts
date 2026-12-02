import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { and, eq } from "drizzle-orm";
import {
  accessTokenLifetimeSeconds,
  authMiddleware,
  createAccessToken,
  type AuthEnv,
} from "../auth";
import { db } from "../db";
import { isEmailConflict, isUsernameConflict } from "../db/errors";
import { USER_ROLES, users } from "../db/schema";
import { createDatabaseErrorReporter, errorSchema } from "../responses";
import { validationErrorResponse } from "../validation";
import { emailSchema, passwordSchema, usernameSchema } from "./users";

const userSchema = z.object({
  id: z.uuid(),
  username: z.string(),
  email: z.email().nullable().describe("Null for accounts created before email was required"),
  role: z.enum(USER_ROLES),
  themeColor: z.string().describe("Background color as #rrggbb"),
  accentColor: z.string().describe("Accent color as #rrggbb"),
});

const userFields = {
  id: users.id,
  username: users.username,
  email: users.email,
  role: users.role,
  themeColor: users.themeColor,
  accentColor: users.accentColor,
};
const authResponseSchema = z.object({
  accessToken: z.string(),
  tokenType: z.literal("Bearer"),
  expiresIn: z.number(),
  user: userSchema,
});

const reportDatabaseError = createDatabaseErrorReporter("Authentication");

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
            schema: z.object({
              username: usernameSchema,
              email: emailSchema,
              password: passwordSchema,
            }),
          },
        },
      },
    },
    responses: {
      201: {
        description: "User registered and access token issued",
        content: { "application/json": { schema: authResponseSchema } },
      },
      400: validationErrorResponse,
      409: {
        description: "Username or email already exists",
        content: { "application/json": { schema: errorSchema } },
      },
      500: {
        description: "Could not register user",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    const { username, email, password } = c.req.valid("json");
    try {
      const [user] = await db
        .insert(users)
        .values({ username, email, password: await Bun.password.hash(password) })
        .returning(userFields);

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
      if (isEmailConflict(error)) {
        return c.json({ error: "Email already exists" }, 409);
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
      400: validationErrorResponse,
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
        .select({ ...userFields, password: users.password })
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
          user: {
            id: user.id,
            username: user.username,
            email: user.email,
            role: user.role,
            themeColor: user.themeColor,
            accentColor: user.accentColor,
          },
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
