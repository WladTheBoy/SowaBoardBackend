import { inArray, or } from "drizzle-orm";
import server from "../index";
import { db } from "../db";
import {
  conversationMembers,
  conversations,
  friendships,
  messages,
  pages,
  projectInvitations,
  projectMembers,
  projects,
  tickets,
  users,
} from "../db/schema";

export type TestUser = { id: string; username: string; email: string; token: string };

type RequestOptions = { token?: string; body?: unknown };

export type TestResponse = { status: number; json: unknown };

export async function request(
  method: string,
  path: string,
  options: RequestOptions = {},
): Promise<TestResponse> {
  const headers = new Headers();
  if (options.token !== undefined) headers.set("Authorization", `Bearer ${options.token}`);
  if (options.body !== undefined) headers.set("Content-Type", "application/json");

  const response = await server.fetch(
    new Request(`http://localhost${path}`, {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    }),
  );
  const text = await response.text();
  return { status: response.status, json: text === "" ? null : JSON.parse(text) };
}

export function field(value: unknown, key: string): unknown {
  if (typeof value !== "object" || value === null || !(key in value)) {
    throw new Error(`Expected an object with "${key}", got ${JSON.stringify(value)}`);
  }
  return Object.entries(value).find(([name]) => name === key)?.[1];
}

export function stringField(value: unknown, key: string): string {
  const result = field(value, key);
  if (typeof result !== "string") {
    throw new Error(`Expected "${key}" to be a string, got ${JSON.stringify(result)}`);
  }
  return result;
}

export async function createTestUser(): Promise<TestUser> {
  const username = `test_claude_${crypto.randomUUID().slice(0, 12)}`;
  const email = `${username}@example.com`;
  const response = await request("POST", "/auth/register", {
    body: { username, email, password: crypto.randomUUID() },
  });
  if (response.status !== 201) {
    throw new Error(`Registering ${username} failed with ${response.status}`);
  }
  return {
    id: stringField(field(response.json, "user"), "id"),
    username,
    email,
    token: stringField(response.json, "accessToken"),
  };
}

export async function makeFriends(a: TestUser, b: TestUser): Promise<void> {
  const sent = await request("POST", "/friends/requests", {
    token: a.token,
    body: { username: b.username },
  });
  const accepted = await request("POST", `/friends/requests/${stringField(sent.json, "id")}/accept`, {
    token: b.token,
  });
  if (accepted.status !== 200) {
    throw new Error(`Accepting friend request failed with ${accepted.status}`);
  }
}

export async function inviteAndAccept(
  owner: TestUser,
  projectId: string,
  user: TestUser,
): Promise<void> {
  const invited = await request("POST", `/projects/${projectId}/invitations`, {
    token: owner.token,
    body: { userId: user.id },
  });
  if (invited.status !== 201) {
    throw new Error(`Inviting ${user.username} failed with ${invited.status}`);
  }
  const accepted = await request(
    "POST",
    `/project-invitations/${stringField(invited.json, "id")}/accept`,
    { token: user.token },
  );
  if (accepted.status !== 200) {
    throw new Error(`Accepting the invitation failed with ${accepted.status}`);
  }
}

// Removes every row the test users touched, children first because no foreign key cascades.
export async function cleanupTestUsers(testUsers: TestUser[]): Promise<void> {
  const ids = testUsers.map((user) => user.id);
  if (ids.length === 0) return;

  await db.transaction(async (tx) => {
    const conversationIds = (
      await tx
        .select({ id: conversationMembers.conversationId })
        .from(conversationMembers)
        .where(inArray(conversationMembers.userId, ids))
    ).map((row) => row.id);

    if (conversationIds.length > 0) {
      await tx.delete(messages).where(inArray(messages.conversationId, conversationIds));
      await tx
        .delete(conversationMembers)
        .where(inArray(conversationMembers.conversationId, conversationIds));
      await tx.delete(conversations).where(inArray(conversations.id, conversationIds));
    }
    const projectIds = (
      await tx
        .select({ id: projectMembers.projectId })
        .from(projectMembers)
        .where(inArray(projectMembers.userId, ids))
    ).map((row) => row.id);

    await tx
      .delete(projectInvitations)
      .where(
        or(
          inArray(projectInvitations.inviterId, ids),
          inArray(projectInvitations.inviteeId, ids),
          projectIds.length > 0 ? inArray(projectInvitations.projectId, projectIds) : undefined,
        ),
      );
    if (projectIds.length > 0) {
      await tx.delete(pages).where(inArray(pages.projectId, projectIds));
      await tx.delete(tickets).where(inArray(tickets.projectId, projectIds));
      await tx.delete(projectMembers).where(inArray(projectMembers.projectId, projectIds));
      await tx.delete(projects).where(inArray(projects.id, projectIds));
    }
    await tx
      .delete(friendships)
      .where(or(inArray(friendships.requesterId, ids), inArray(friendships.addresseeId, ids)));
    await tx.delete(users).where(inArray(users.id, ids));
  });
}
