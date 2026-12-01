import { afterAll, describe, expect, test } from "bun:test";
import {
  cleanupTestUsers,
  createTestUser,
  field,
  makeFriends,
  request,
  stringField,
  type TestUser,
} from "./helpers";

const createdUsers: TestUser[] = [];

async function newUser(): Promise<TestUser> {
  const user = await createTestUser();
  createdUsers.push(user);
  return user;
}

async function openConversation(user: TestUser, partner: TestUser): Promise<string> {
  const response = await request("POST", "/conversations", {
    token: user.token,
    body: { userId: partner.id },
  });
  if (response.status !== 200 && response.status !== 201) {
    throw new Error(`Opening conversation failed with ${response.status}`);
  }
  return stringField(response.json, "id");
}

function sendMessage(user: TestUser, conversationId: string, body: string, clientMessageId = crypto.randomUUID()) {
  return request("POST", `/conversations/${conversationId}/messages`, {
    token: user.token,
    body: { body, clientMessageId },
  });
}

function itemsOf(page: unknown): { id: string; createdAt: string }[] {
  const items = field(page, "items");
  if (!Array.isArray(items)) throw new Error("Expected items to be an array");
  return items.map((item: unknown) => ({
    id: stringField(item, "id"),
    createdAt: stringField(item, "createdAt"),
  }));
}

function nextCursorOf(page: unknown): string | null {
  const cursor = field(page, "nextCursor");
  if (cursor !== null && typeof cursor !== "string") throw new Error("Invalid nextCursor");
  return cursor;
}

afterAll(async () => {
  await cleanupTestUsers(createdUsers);
});

describe("POST /conversations", () => {
  test("requires an accepted friendship", async () => {
    const [alice, bob] = [await newUser(), await newUser()];

    const strangers = await request("POST", "/conversations", {
      token: alice.token,
      body: { userId: bob.id },
    });
    expect(strangers.status).toBe(403);

    await request("POST", "/friends/requests", { token: alice.token, body: { username: bob.username } });
    const pending = await request("POST", "/conversations", {
      token: alice.token,
      body: { userId: bob.id },
    });
    expect(pending.status).toBe(403);
  });

  test("creates a direct conversation once and reuses it", async () => {
    const [alice, bob] = [await newUser(), await newUser()];
    await makeFriends(alice, bob);

    const created = await request("POST", "/conversations", {
      token: alice.token,
      body: { userId: bob.id },
    });
    expect(created.status).toBe(201);
    expect(created.json).toMatchObject({
      type: "direct",
      partner: { id: bob.id, username: bob.username },
      lastMessage: null,
      unreadCount: 0,
    });

    const reused = await request("POST", "/conversations", {
      token: bob.token,
      body: { userId: alice.id },
    });
    expect(reused.status).toBe(200);
    expect(stringField(reused.json, "id")).toBe(stringField(created.json, "id"));
  });

  test("creates only one conversation under concurrent requests", async () => {
    const [alice, bob] = [await newUser(), await newUser()];
    await makeFriends(alice, bob);

    const ids = await Promise.all([
      openConversation(alice, bob),
      openConversation(bob, alice),
      openConversation(alice, bob),
    ]);
    expect(new Set(ids).size).toBe(1);
  });

  test("rejects a conversation with yourself", async () => {
    const alice = await newUser();
    const response = await request("POST", "/conversations", {
      token: alice.token,
      body: { userId: alice.id },
    });
    expect(response.status).toBe(400);
  });
});

describe("membership", () => {
  test("non-members get 404 on every conversation endpoint", async () => {
    const [alice, bob, mallory] = [await newUser(), await newUser(), await newUser()];
    await makeFriends(alice, bob);
    const conversationId = await openConversation(alice, bob);

    const list = await request("GET", `/conversations/${conversationId}/messages`, {
      token: mallory.token,
    });
    expect(list.status).toBe(404);

    const send = await sendMessage(mallory, conversationId, "hello");
    expect(send.status).toBe(404);

    const read = await request("POST", `/conversations/${conversationId}/read`, {
      token: mallory.token,
    });
    expect(read.status).toBe(404);

    const overview = await request("GET", "/conversations", { token: mallory.token });
    expect(overview.json).toEqual([]);
  });
});

describe("messages", () => {
  test("pages through all messages with a cursor, newest first", async () => {
    const [alice, bob] = [await newUser(), await newUser()];
    await makeFriends(alice, bob);
    const conversationId = await openConversation(alice, bob);

    for (let index = 0; index < 5; index++) {
      expect((await sendMessage(alice, conversationId, `message ${index}`)).status).toBe(201);
    }

    const seen: { id: string; createdAt: string }[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const query: string = cursor === null ? "limit=2" : `limit=2&before=${cursor}`;
      const page = await request("GET", `/conversations/${conversationId}/messages?${query}`, {
        token: bob.token,
      });
      expect(page.status).toBe(200);
      seen.push(...itemsOf(page.json));
      cursor = nextCursorOf(page.json);
      pages++;
    } while (cursor !== null);

    expect(pages).toBe(3);
    expect(seen).toHaveLength(5);
    expect(new Set(seen.map((message) => message.id)).size).toBe(5);
    for (let index = 1; index < seen.length; index++) {
      const newer = seen[index - 1]!;
      const older = seen[index]!;
      const ordered =
        newer.createdAt > older.createdAt ||
        (newer.createdAt === older.createdAt && newer.id > older.id);
      expect(ordered).toBe(true);
    }
  });

  test("rejects an invalid cursor and limit", async () => {
    const [alice, bob] = [await newUser(), await newUser()];
    await makeFriends(alice, bob);
    const conversationId = await openConversation(alice, bob);

    const badCursor = await request("GET", `/conversations/${conversationId}/messages?before=garbage`, {
      token: alice.token,
    });
    expect(badCursor.status).toBe(400);

    const badLimit = await request("GET", `/conversations/${conversationId}/messages?limit=101`, {
      token: alice.token,
    });
    expect(badLimit.status).toBe(400);
  });

  test("sending is idempotent per clientMessageId", async () => {
    const [alice, bob, carol] = [await newUser(), await newUser(), await newUser()];
    await makeFriends(alice, bob);
    await makeFriends(alice, carol);
    const withBob = await openConversation(alice, bob);
    const withCarol = await openConversation(alice, carol);
    const clientMessageId = crypto.randomUUID();

    const first = await sendMessage(alice, withBob, "  hello  ", clientMessageId);
    expect(first.status).toBe(201);
    expect(first.json).toMatchObject({
      conversationId: withBob,
      senderId: alice.id,
      body: "hello",
      clientMessageId,
    });

    const retry = await sendMessage(alice, withBob, "hello", clientMessageId);
    expect(retry.status).toBe(200);
    expect(stringField(retry.json, "id")).toBe(stringField(first.json, "id"));

    const elsewhere = await sendMessage(alice, withCarol, "hello", clientMessageId);
    expect(elsewhere.status).toBe(409);

    const page = await request("GET", `/conversations/${withBob}/messages`, { token: bob.token });
    expect(itemsOf(page.json)).toHaveLength(1);
  });

  test("concurrent retries store the message once", async () => {
    const [alice, bob] = [await newUser(), await newUser()];
    await makeFriends(alice, bob);
    const conversationId = await openConversation(alice, bob);
    const clientMessageId = crypto.randomUUID();

    const responses = await Promise.all([
      sendMessage(alice, conversationId, "once", clientMessageId),
      sendMessage(alice, conversationId, "once", clientMessageId),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 201]);

    const page = await request("GET", `/conversations/${conversationId}/messages`, {
      token: alice.token,
    });
    expect(itemsOf(page.json)).toHaveLength(1);
  });

  test("rejects empty messages", async () => {
    const [alice, bob] = [await newUser(), await newUser()];
    await makeFriends(alice, bob);
    const conversationId = await openConversation(alice, bob);

    const response = await sendMessage(alice, conversationId, "   ");
    expect(response.status).toBe(400);
  });

  test("removing the friendship blocks sending but keeps the history readable", async () => {
    const [alice, bob] = [await newUser(), await newUser()];
    await makeFriends(alice, bob);
    const conversationId = await openConversation(alice, bob);
    await sendMessage(alice, conversationId, "before");

    expect((await request("DELETE", `/friends/${alice.id}`, { token: bob.token })).status).toBe(204);

    const send = await sendMessage(alice, conversationId, "after");
    expect(send.status).toBe(403);

    const page = await request("GET", `/conversations/${conversationId}/messages`, {
      token: bob.token,
    });
    expect(page.status).toBe(200);
    expect(itemsOf(page.json)).toHaveLength(1);
  });
});

describe("GET /conversations", () => {
  test("returns last message and unread count, sorted by latest message", async () => {
    const [alice, bob, carol] = [await newUser(), await newUser(), await newUser()];
    await makeFriends(alice, bob);
    await makeFriends(alice, carol);
    const withBob = await openConversation(alice, bob);
    const withCarol = await openConversation(alice, carol);

    await sendMessage(bob, withBob, "one");
    await sendMessage(bob, withBob, "two");
    await sendMessage(alice, withBob, "mine");
    await openConversation(alice, carol);

    const overview = await request("GET", "/conversations", { token: alice.token });
    expect(overview.status).toBe(200);
    expect(overview.json).toMatchObject([
      {
        id: withBob,
        partner: { id: bob.id },
        lastMessage: { body: "mine", senderId: alice.id },
        unreadCount: 2,
      },
      { id: withCarol, lastMessage: null, unreadCount: 0 },
    ]);

    const read = await request("POST", `/conversations/${withBob}/read`, { token: alice.token });
    expect(read.status).toBe(204);

    const afterRead = await request("GET", "/conversations", { token: alice.token });
    expect(afterRead.json).toMatchObject([{ id: withBob, unreadCount: 0 }, { id: withCarol }]);

    const bobsView = await request("GET", "/conversations", { token: bob.token });
    expect(bobsView.json).toMatchObject([{ id: withBob, partner: { id: alice.id }, unreadCount: 1 }]);
  });
});
