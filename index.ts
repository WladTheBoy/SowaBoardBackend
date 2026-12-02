import { swaggerUI } from "@hono/swagger-ui";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { sql } from "drizzle-orm";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { stringify } from "yaml";
import { db } from "./db";
import { describeDatabaseError } from "./db/errors";
import { authRoutes } from "./routes/auth";
import { conversationsRoutes } from "./routes/conversations";
import { friendsRoutes } from "./routes/friends";
import { pagesRoutes } from "./routes/pages";
import { projectInvitationsRoutes } from "./routes/projectInvitations";
import { projectMembersRoutes } from "./routes/projectMembers";
import { projectsRoutes } from "./routes/projects";
import { ticketsRoutes } from "./routes/tickets";
import { usersRoutes } from "./routes/users";
import { validationHook } from "./validation";

// Sub-routers mounted via app.route() inherit this hook.
const app = new OpenAPIHono({ defaultHook: validationHook });

app.onError((error, c) => {
  if (error instanceof HTTPException) {
    return c.json({ error: error.message || "Request failed" }, error.status);
  }

  console.error("Unhandled request error:", describeDatabaseError(error));
  return c.json({ error: "Internal server error" }, 500);
});

app.notFound((c) => c.json({ error: "Not found" }, 404));

const corsOrigins = (
  Bun.env.CORS_ORIGIN ?? "http://localhost:5173,http://127.0.0.1:5173"
)
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

if (corsOrigins.length === 0) {
  throw new Error("CORS_ORIGIN must contain at least one frontend origin");
}

app.use(
  "*",
  cors({
    origin: corsOrigins,
    allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization"],
    maxAge: 600,
  }),
);

app.openAPIRegistry.registerComponent("securitySchemes", "BearerAuth", {
  type: "http",
  scheme: "bearer",
  bearerFormat: "JWT",
});

app.openapi(
  createRoute({
    method: "get",
    path: "/",
    summary: "Backend status",
    description: "Confirms that the SowaBoard backend is running.",
    tags: ["Health"],
    responses: {
      200: {
        description: "Backend is running",
        content: {
          "text/plain": {
            schema: z.string(),
          },
        },
      },
    },
  }),
  (c) => c.text("SowaBoardBackend is running"),
);

app.openapi(
  createRoute({
    method: "get",
    path: "/health/db",
    summary: "Database connection status",
    description: "Checks whether the backend can run a query against PostgreSQL.",
    tags: ["Health"],
    responses: {
      200: {
        description: "Database is connected",
        content: {
          "application/json": {
            schema: z.object({
              status: z.literal("ok"),
              database: z.literal("connected"),
            }),
          },
        },
      },
      503: {
        description: "Database is unavailable",
        content: {
          "application/json": {
            schema: z.object({
              status: z.literal("error"),
              database: z.literal("unavailable"),
            }),
          },
        },
      },
    },
  }),
  async (c) => {
    try {
      await db.execute(sql`select 1`);
      return c.json({ status: "ok", database: "connected" } as const, 200);
    } catch (error) {
      console.error("Database health check failed:", describeDatabaseError(error));
      return c.json({ status: "error", database: "unavailable" } as const, 503);
    }
  },
);

app.route("/", usersRoutes);
app.route("/", authRoutes);
app.route("/", pagesRoutes);
app.route("/", projectsRoutes);
app.route("/", projectMembersRoutes);
app.route("/", projectInvitationsRoutes);
app.route("/", ticketsRoutes);
app.route("/", friendsRoutes);
app.route("/", conversationsRoutes);

const openApiConfig = {
  openapi: "3.1.0" as const,
  info: {
    title: "SowaBoard Backend API",
    version: "1.0.0",
    description: "API documentation for the SowaBoard backend.",
  },
  tags: [
    { name: "Health", description: "Backend and database health checks." },
    { name: "Auth", description: "Registration, login, and JWT account endpoints." },
    { name: "Users", description: "User management endpoints." },
    { name: "Pages", description: "Project page and document management endpoints." },
    { name: "Projects", description: "Project management endpoints." },
    { name: "Tickets", description: "Ticket management endpoints." },
    { name: "Ticket Statuses", description: "Available ticket status values." },
    { name: "Ticket Priorities", description: "Available ticket priority values." },
    { name: "Friends", description: "Friend requests and friend list." },
    { name: "Conversations", description: "Direct conversations between friends." },
  ],
};

app.get("/openapi.yaml", (c) =>
  c.body(stringify(app.getOpenAPI31Document(openApiConfig)), 200, {
    "Content-Type": "application/yaml; charset=utf-8",
    "Content-Disposition": 'attachment; filename="openapi.yaml"',
  }),
);

app.get("/docs", swaggerUI({ url: "/openapi.yaml" }));

export default {
  port: Number(Bun.env.PORT ?? 3000),
  fetch: app.fetch,
};