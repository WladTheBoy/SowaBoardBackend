import { and, eq, or } from "drizzle-orm";
import { db } from "../db";
import { friendships, users } from "./schema";

/** True when both users have an accepted friendship and `otherId` is not deleted. */
export async function areFriends(userId: string, otherId: string): Promise<boolean> {
  const [friendship] = await db
    .select({ id: friendships.id })
    .from(friendships)
    .innerJoin(users, and(eq(users.id, otherId), eq(users.isDeleted, false)))
    .where(
      and(
        eq(friendships.status, "accepted"),
        or(
          and(eq(friendships.requesterId, userId), eq(friendships.addresseeId, otherId)),
          and(eq(friendships.requesterId, otherId), eq(friendships.addresseeId, userId)),
        ),
      ),
    )
    .limit(1);
  return friendship !== undefined;
}
