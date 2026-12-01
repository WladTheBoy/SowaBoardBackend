import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { and, asc, desc, eq, or, sql, type SQL } from "drizzle-orm";
import { authMiddleware, type AuthEnv } from "../auth";
import { db } from "../db";
import { isUniqueViolation } from "../db/errors";
import { friendships, users } from "../db/schema";
import { validationErrorResponse, validationErrorSchema } from "../validation";

const userSummarySchema = z.object({
  id: z.uuid(),
  username: z.string(),
});

const friendRequestSchema = z.object({
  id: z.uuid(),
  user: userSummarySchema.describe("The other user of the request"),
  createdAt: z.iso.datetime(),
});

const sentFriendRequestSchema = friendRequestSchema.extend({
  status: z
    .enum(["pending", "accepted"])
    .describe("accepted when the other user had already sent a request to you"),
});

const friendRequestListSchema = z.object({
  incoming: z.array(friendRequestSchema),
  outgoing: z.array(friendRequestSchema),
});

const friendSchema = z.object({
  id: z.uuid(),
  username: z.string(),
  since: z.iso.datetime(),
});

const sendFriendRequestBody = z.object({
  username: z.string().trim().min(1).max(50).describe("Exact username of the other user"),
});

const requestIdParams = z.object({ id: z.uuid() });
const friendUserIdParams = z.object({ userId: z.uuid() });
const errorSchema = z.object({ error: z.string() });

type FriendRequest = z.infer<typeof friendRequestSchema>;
type SentFriendRequest = z.infer<typeof sentFriendRequestSchema>;

type SendResult =
  | { kind: "created" | "accepted"; request: SentFriendRequest }
  | { kind: "notFound" | "self" | "alreadyFriends" | "alreadySent" };

function reportDatabaseError(operation: string, error: unknown): void {
  console.error(`Friend ${operation} failed:`, error);
}

function pairCondition(userId: string, otherId: string): SQL | undefined {
  return or(
    and(eq(friendships.requesterId, userId), eq(friendships.addresseeId, otherId)),
    and(eq(friendships.requesterId, otherId), eq(friendships.addresseeId, userId)),
  );
}

function involvesUser(userId: string): SQL | undefined {
  return or(eq(friendships.requesterId, userId), eq(friendships.addresseeId, userId));
}

function counterpartId(userId: string): SQL<string> {
  return sql<string>`case when ${friendships.requesterId} = ${userId} then ${friendships.addresseeId} else ${friendships.requesterId} end`;
}

async function attemptSendFriendRequest(
  userId: string,
  username: string,
): Promise<SendResult> {
  return db.transaction(async (tx) => {
    const [target] = await tx
      .select({ id: users.id, username: users.username })
      .from(users)
      .where(and(eq(users.username, username), eq(users.isDeleted, false)))
      .limit(1);

    if (!target) {
      return { kind: "notFound" };
    }
    if (target.id === userId) {
      return { kind: "self" };
    }

    const [existing] = await tx
      .select({
        id: friendships.id,
        requesterId: friendships.requesterId,
        status: friendships.status,
      })
      .from(friendships)
      .where(pairCondition(userId, target.id))
      .limit(1)
      .for("update");

    if (!existing) {
      const [created] = await tx
        .insert(friendships)
        .values({ requesterId: userId, addresseeId: target.id })
        .returning({ id: friendships.id, createdAt: friendships.createdAt });
      return {
        kind: "created",
        request: {
          id: created!.id,
          user: target,
          createdAt: created!.createdAt.toISOString(),
          status: "pending",
        },
      };
    }

    switch (existing.status) {
      case "accepted":
        return { kind: "alreadyFriends" };
      // Blocked pairs look like an unknown user, so the request reveals nothing.
      case "blocked":
        return { kind: "notFound" };
      case "pending": {
        if (existing.requesterId === userId) {
          return { kind: "alreadySent" };
        }
        const [accepted] = await tx
          .update(friendships)
          .set({ status: "accepted", respondedAt: new Date() })
          .where(eq(friendships.id, existing.id))
          .returning({ id: friendships.id, createdAt: friendships.createdAt });
        return {
          kind: "accepted",
          request: {
            id: accepted!.id,
            user: target,
            createdAt: accepted!.createdAt.toISOString(),
            status: "accepted",
          },
        };
      }
      case "declined": {
        const [renewed] = await tx
          .update(friendships)
          .set({
            requesterId: userId,
            addresseeId: target.id,
            status: "pending",
            createdAt: new Date(),
            respondedAt: null,
          })
          .where(eq(friendships.id, existing.id))
          .returning({ id: friendships.id, createdAt: friendships.createdAt });
        return {
          kind: "created",
          request: {
            id: renewed!.id,
            user: target,
            createdAt: renewed!.createdAt.toISOString(),
            status: "pending",
          },
        };
      }
    }
  });
}

// Two users requesting each other at the same time both see no row; the loser of the insert
// race hits the pair index and is re-evaluated, which then takes the auto-accept path.
async function sendFriendRequest(userId: string, username: string): Promise<SendResult> {
  try {
    return await attemptSendFriendRequest(userId, username);
  } catch (error) {
    if (isUniqueViolation(error, "friendships_pair_unique")) {
      return attemptSendFriendRequest(userId, username);
    }
    throw error;
  }
}

export const friendsRoutes = new OpenAPIHono<AuthEnv>();
friendsRoutes.use("/friends", authMiddleware);
friendsRoutes.use("/friends/*", authMiddleware);

friendsRoutes.openapi(
  createRoute({
    method: "post",
    path: "/friends/requests",
    summary: "Send a friend request",
    description:
      "Sends a friend request to the user with exactly this username. If that user already sent you a pending request, it is accepted instead (200). A previously declined request can be sent again.",
    tags: ["Friends"],
    security: [{ BearerAuth: [] }],
    request: {
      body: { content: { "application/json": { schema: sendFriendRequestBody } } },
    },
    responses: {
      200: {
        description: "The other user's pending request was accepted",
        content: { "application/json": { schema: sentFriendRequestSchema } },
      },
      201: {
        description: "Friend request created",
        content: { "application/json": { schema: sentFriendRequestSchema } },
      },
      400: {
        description: "Invalid request, or a request to yourself",
        content: {
          "application/json": { schema: z.union([validationErrorSchema, errorSchema]) },
        },
      },
      404: {
        description: "User not found",
        content: { "application/json": { schema: errorSchema } },
      },
      409: {
        description: "Already friends, or a request to this user is already pending",
        content: { "application/json": { schema: errorSchema } },
      },
      500: {
        description: "Could not send friend request",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    const { username } = c.req.valid("json");
    const userId = c.get("authenticatedUser").id;

    try {
      const result = await sendFriendRequest(userId, username);
      switch (result.kind) {
        case "created":
          return c.json(result.request, 201);
        case "accepted":
          return c.json(result.request, 200);
        case "notFound":
          return c.json({ error: "User not found" }, 404);
        case "self":
          return c.json({ error: "Cannot send a friend request to yourself" }, 400);
        case "alreadyFriends":
          return c.json({ error: "Already friends" }, 409);
        case "alreadySent":
          return c.json({ error: "Friend request already sent" }, 409);
      }
    } catch (error) {
      reportDatabaseError("request creation", error);
      return c.json({ error: "Could not send friend request" }, 500);
    }
  },
);

friendsRoutes.openapi(
  createRoute({
    method: "get",
    path: "/friends/requests",
    summary: "List pending friend requests",
    description: "Returns pending requests sent to you (incoming) and by you (outgoing), newest first.",
    tags: ["Friends"],
    security: [{ BearerAuth: [] }],
    responses: {
      200: {
        description: "Pending friend requests returned",
        content: { "application/json": { schema: friendRequestListSchema } },
      },
      500: {
        description: "Could not list friend requests",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    const userId = c.get("authenticatedUser").id;

    try {
      const rows = await db
        .select({
          id: friendships.id,
          requesterId: friendships.requesterId,
          createdAt: friendships.createdAt,
          otherId: users.id,
          otherUsername: users.username,
        })
        .from(friendships)
        .innerJoin(users, eq(users.id, counterpartId(userId)))
        .where(
          and(
            involvesUser(userId),
            eq(friendships.status, "pending"),
            eq(users.isDeleted, false),
          ),
        )
        .orderBy(desc(friendships.createdAt));

      const incoming: FriendRequest[] = [];
      const outgoing: FriendRequest[] = [];
      for (const row of rows) {
        const request = {
          id: row.id,
          user: { id: row.otherId, username: row.otherUsername },
          createdAt: row.createdAt.toISOString(),
        };
        (row.requesterId === userId ? outgoing : incoming).push(request);
      }

      return c.json({ incoming, outgoing }, 200);
    } catch (error) {
      reportDatabaseError("request listing", error);
      return c.json({ error: "Could not list friend requests" }, 500);
    }
  },
);

friendsRoutes.openapi(
  createRoute({
    method: "post",
    path: "/friends/requests/{id}/accept",
    summary: "Accept a friend request",
    description: "Only the addressee of a pending request can accept it.",
    tags: ["Friends"],
    security: [{ BearerAuth: [] }],
    request: { params: requestIdParams },
    responses: {
      200: {
        description: "Friend request accepted, the new friend is returned",
        content: { "application/json": { schema: friendSchema } },
      },
      400: validationErrorResponse,
      403: {
        description: "You sent this request and cannot accept it yourself",
        content: { "application/json": { schema: errorSchema } },
      },
      404: {
        description: "Friend request not found",
        content: { "application/json": { schema: errorSchema } },
      },
      409: {
        description: "Friend request is no longer pending",
        content: { "application/json": { schema: errorSchema } },
      },
      500: {
        description: "Could not accept friend request",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    const { id } = c.req.valid("param");
    const userId = c.get("authenticatedUser").id;

    try {
      const result = await db.transaction(async (tx) => {
        const [request] = await tx
          .select({
            requesterId: friendships.requesterId,
            addresseeId: friendships.addresseeId,
            status: friendships.status,
          })
          .from(friendships)
          .where(and(eq(friendships.id, id), involvesUser(userId)))
          .limit(1)
          .for("update");

        if (!request) return { kind: "notFound" } as const;
        if (request.addresseeId !== userId) return { kind: "forbidden" } as const;
        if (request.status !== "pending") return { kind: "notPending" } as const;

        const respondedAt = new Date();
        await tx
          .update(friendships)
          .set({ status: "accepted", respondedAt })
          .where(eq(friendships.id, id));

        const [requester] = await tx
          .select({ id: users.id, username: users.username })
          .from(users)
          .where(eq(users.id, request.requesterId))
          .limit(1);

        return {
          kind: "accepted",
          friend: {
            id: requester!.id,
            username: requester!.username,
            since: respondedAt.toISOString(),
          },
        } as const;
      });

      switch (result.kind) {
        case "accepted":
          return c.json(result.friend, 200);
        case "notFound":
          return c.json({ error: "Friend request not found" }, 404);
        case "forbidden":
          return c.json({ error: "Forbidden" }, 403);
        case "notPending":
          return c.json({ error: "Friend request is not pending" }, 409);
      }
    } catch (error) {
      reportDatabaseError("request acceptance", error);
      return c.json({ error: "Could not accept friend request" }, 500);
    }
  },
);

friendsRoutes.openapi(
  createRoute({
    method: "post",
    path: "/friends/requests/{id}/decline",
    summary: "Decline or withdraw a friend request",
    description:
      "The addressee declines a pending request, or the requester withdraws it. The request can be sent again later.",
    tags: ["Friends"],
    security: [{ BearerAuth: [] }],
    request: { params: requestIdParams },
    responses: {
      204: { description: "Friend request declined" },
      400: validationErrorResponse,
      404: {
        description: "Friend request not found",
        content: { "application/json": { schema: errorSchema } },
      },
      409: {
        description: "Friend request is no longer pending",
        content: { "application/json": { schema: errorSchema } },
      },
      500: {
        description: "Could not decline friend request",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    const { id } = c.req.valid("param");
    const userId = c.get("authenticatedUser").id;

    try {
      const [declined] = await db
        .update(friendships)
        .set({ status: "declined", respondedAt: new Date() })
        .where(
          and(eq(friendships.id, id), involvesUser(userId), eq(friendships.status, "pending")),
        )
        .returning({ id: friendships.id });

      if (declined) {
        return c.body(null, 204);
      }

      const [existing] = await db
        .select({ id: friendships.id })
        .from(friendships)
        .where(and(eq(friendships.id, id), involvesUser(userId)))
        .limit(1);

      if (!existing) {
        return c.json({ error: "Friend request not found" }, 404);
      }
      return c.json({ error: "Friend request is not pending" }, 409);
    } catch (error) {
      reportDatabaseError("request decline", error);
      return c.json({ error: "Could not decline friend request" }, 500);
    }
  },
);

friendsRoutes.openapi(
  createRoute({
    method: "get",
    path: "/friends",
    summary: "List friends",
    description: "Returns all accepted friends, sorted by username.",
    tags: ["Friends"],
    security: [{ BearerAuth: [] }],
    responses: {
      200: {
        description: "Friends returned",
        content: { "application/json": { schema: z.array(friendSchema) } },
      },
      500: {
        description: "Could not list friends",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    const userId = c.get("authenticatedUser").id;

    try {
      const rows = await db
        .select({
          id: users.id,
          username: users.username,
          since: sql<Date>`coalesce(${friendships.respondedAt}, ${friendships.createdAt})`.mapWith(
            friendships.createdAt,
          ),
        })
        .from(friendships)
        .innerJoin(users, eq(users.id, counterpartId(userId)))
        .where(
          and(
            involvesUser(userId),
            eq(friendships.status, "accepted"),
            eq(users.isDeleted, false),
          ),
        )
        .orderBy(asc(users.username));

      return c.json(
        rows.map((row) => ({ ...row, since: row.since.toISOString() })),
        200,
      );
    } catch (error) {
      reportDatabaseError("listing", error);
      return c.json({ error: "Could not list friends" }, 500);
    }
  },
);

friendsRoutes.openapi(
  createRoute({
    method: "delete",
    path: "/friends/{userId}",
    summary: "Remove a friend",
    description:
      "Ends the friendship. Existing direct chats stay readable, but no new messages can be sent.",
    tags: ["Friends"],
    security: [{ BearerAuth: [] }],
    request: { params: friendUserIdParams },
    responses: {
      204: { description: "Friend removed" },
      400: validationErrorResponse,
      404: {
        description: "Friend not found",
        content: { "application/json": { schema: errorSchema } },
      },
      500: {
        description: "Could not remove friend",
        content: { "application/json": { schema: errorSchema } },
      },
    },
  }),
  async (c) => {
    const { userId: friendId } = c.req.valid("param");
    const userId = c.get("authenticatedUser").id;

    try {
      const [removed] = await db
        .delete(friendships)
        .where(and(pairCondition(userId, friendId), eq(friendships.status, "accepted")))
        .returning({ id: friendships.id });

      if (!removed) {
        return c.json({ error: "Friend not found" }, 404);
      }
      return c.body(null, 204);
    } catch (error) {
      reportDatabaseError("removal", error);
      return c.json({ error: "Could not remove friend" }, 500);
    }
  },
);
