import { and, eq } from "drizzle-orm";
import { createMiddleware } from "hono/factory";
import { jwt, sign, type JwtVariables } from "hono/jwt";
import { db } from "./db";
import { describeDatabaseError } from "./db/errors";
import { users, type UserRole } from "./db/schema";

export type AuthEnv = {
  Variables: JwtVariables & {
    authenticatedUser: {
      id: string;
      username: string;
      email: string | null;
      role: UserRole;
      themeColor: string;
      accentColor: string;
    };
  };
};

const jwtSecret = (() => {
  const secret = Bun.env.JWT_SECRET;
  if (!secret || new TextEncoder().encode(secret).length < 32) {
    throw new Error("JWT_SECRET must be set to a random secret of at least 32 bytes");
  }
  return secret;
})();

const verifyJwt = jwt({
  secret: jwtSecret,
  alg: "HS256",
  verification: { iss: "sowaboard-backend" },
});

export const accessTokenLifetimeSeconds = 60 * 60;

export function createAccessToken(user: { id: string; username: string }): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return sign(
    {
      sub: user.id,
      username: user.username,
      iss: "sowaboard-backend",
      iat: now,
      exp: now + accessTokenLifetimeSeconds,
    },
    jwtSecret,
    "HS256",
  );
}

export const authMiddleware = createMiddleware<AuthEnv>(async (c, next) => {
  // Mounted routers are merged into one route list, so several registrations can match the
  // same request (e.g. "/projects/*" and "/projects/:id/members"). Authenticate only once.
  if (c.get("authenticatedUser") !== undefined) {
    return next();
  }

  try {
    await verifyJwt(c, async () => {});
  } catch {
    return c.json({ error: "Unauthorized" }, 401);
  }

  const subject = c.get("jwtPayload").sub;
  if (
    typeof subject !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      subject,
    )
  ) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  try {
    const [user] = await db
      .select({
        id: users.id,
        username: users.username,
        email: users.email,
        role: users.role,
        themeColor: users.themeColor,
        accentColor: users.accentColor,
      })
      .from(users)
      .where(and(eq(users.id, subject), eq(users.isDeleted, false)))
      .limit(1);

    if (!user) {
      return c.json({ error: "Unauthorized" }, 401);
    }

    c.set("authenticatedUser", user);
  } catch (error) {
    console.error("Authentication user lookup failed:", describeDatabaseError(error));
    return c.json({ error: "Authentication unavailable" }, 503);
  }

  await next();
});
