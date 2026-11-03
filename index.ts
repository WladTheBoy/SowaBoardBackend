import { swaggerUI } from "@hono/swagger-ui";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { sql } from "drizzle-orm";
import { stringify } from "yaml";
import { db } from "./db";
import { usersRoutes } from "./routes/users";

const app = new OpenAPIHono();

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
      console.error("Database health check failed:", error);
      return c.json({ status: "error", database: "unavailable" } as const, 503);
    }
  },
);

app.route("/", usersRoutes);

const openApiConfig = {
  openapi: "3.1.0",
  info: {
    title: "SowaBoard Backend API",
    version: "1.0.0",
    description: "API documentation for the SowaBoard backend.",
  },
} as const;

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