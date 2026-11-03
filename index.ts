import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { db } from "./db";

const app = new Hono();

app.get("/", (c) => c.text("SowaBoardBackend is running"));

app.get("/health/db", async (c) => {
  try {
    await db.execute(sql`select 1`);
    return c.json({ status: "ok", database: "connected" });
  } catch (error) {
    console.error("Database health check failed:", error);
    return c.json({ status: "error", database: "unavailable" }, 503);
  }
});

export default {
  port: Number(Bun.env.PORT ?? 3000),
  fetch: app.fetch,
};