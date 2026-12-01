import { afterAll, describe, expect, test } from "bun:test";
import {
  cleanupTestUsers,
  createTestUser,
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

function sendRequest(from: TestUser, username: string) {
  return request("POST", "/friends/requests", { token: from.token, body: { username } });
}

afterAll(async () => {
  await cleanupTestUsers(createdUsers);
});

describe("POST /friends/requests", () => {
  test("creates a pending request and rejects a duplicate", async () => {
    const [alice, bob] = [await newUser(), await newUser()];

    const first = await sendRequest(alice, bob.username);
    expect(first.status).toBe(201);
    expect(first.json).toMatchObject({
      status: "pending",
      user: { id: bob.id, username: bob.username },
    });

    const duplicate = await sendRequest(alice, bob.username);
    expect(duplicate.status).toBe(409);
    expect(duplicate.json).toEqual({ error: "Friend request already sent" });
  });

  test("accepts directly when the other user already sent a request", async () => {
    const [alice, bob] = [await newUser(), await newUser()];
    await sendRequest(alice, bob.username);

    const reverse = await sendRequest(bob, alice.username);
    expect(reverse.status).toBe(200);
    expect(reverse.json).toMatchObject({ status: "accepted", user: { id: alice.id } });

    const again = await sendRequest(alice, bob.username);
    expect(again.status).toBe(409);
    expect(again.json).toEqual({ error: "Already friends" });
  });

  test("rejects requests to yourself and to unknown users", async () => {
    const alice = await newUser();

    const self = await sendRequest(alice, alice.username);
    expect(self.status).toBe(400);

    const unknown = await sendRequest(alice, `test_claude_missing_${crypto.randomUUID().slice(0, 12)}`);
    expect(unknown.status).toBe(404);
  });

  test("allows a new request after a decline", async () => {
    const [alice, bob] = [await newUser(), await newUser()];
    const sent = await sendRequest(alice, bob.username);

    const declined = await request("POST", `/friends/requests/${stringField(sent.json, "id")}/decline`, {
      token: bob.token,
    });
    expect(declined.status).toBe(204);

    const renewed = await sendRequest(bob, alice.username);
    expect(renewed.status).toBe(201);
    expect(renewed.json).toMatchObject({ status: "pending", user: { id: alice.id } });
  });
});

describe("accepting friend requests", () => {
  test("only the addressee may accept", async () => {
    const [alice, bob, mallory] = [await newUser(), await newUser(), await newUser()];
    const sent = await sendRequest(alice, bob.username);
    const acceptPath = `/friends/requests/${stringField(sent.json, "id")}/accept`;

    const byRequester = await request("POST", acceptPath, { token: alice.token });
    expect(byRequester.status).toBe(403);

    const byStranger = await request("POST", acceptPath, { token: mallory.token });
    expect(byStranger.status).toBe(404);

    const byAddressee = await request("POST", acceptPath, { token: bob.token });
    expect(byAddressee.status).toBe(200);
    expect(byAddressee.json).toMatchObject({ id: alice.id, username: alice.username });

    const twice = await request("POST", acceptPath, { token: bob.token });
    expect(twice.status).toBe(409);
  });

  test("strangers cannot decline", async () => {
    const [alice, bob, mallory] = [await newUser(), await newUser(), await newUser()];
    const sent = await sendRequest(alice, bob.username);

    const response = await request("POST", `/friends/requests/${stringField(sent.json, "id")}/decline`, {
      token: mallory.token,
    });
    expect(response.status).toBe(404);
  });
});

describe("friend lists", () => {
  test("lists pending requests in both directions", async () => {
    const [alice, bob, carol] = [await newUser(), await newUser(), await newUser()];
    await sendRequest(alice, bob.username);
    await sendRequest(carol, alice.username);

    const response = await request("GET", "/friends/requests", { token: alice.token });
    expect(response.status).toBe(200);
    expect(response.json).toMatchObject({
      outgoing: [{ user: { id: bob.id, username: bob.username } }],
      incoming: [{ user: { id: carol.id, username: carol.username } }],
    });
  });

  test("lists friends and removes them", async () => {
    const [alice, bob] = [await newUser(), await newUser()];
    await makeFriends(alice, bob);

    const friends = await request("GET", "/friends", { token: alice.token });
    expect(friends.status).toBe(200);
    expect(friends.json).toMatchObject([{ id: bob.id, username: bob.username }]);

    const removed = await request("DELETE", `/friends/${bob.id}`, { token: alice.token });
    expect(removed.status).toBe(204);

    const after = await request("GET", "/friends", { token: bob.token });
    expect(after.json).toEqual([]);

    const removedAgain = await request("DELETE", `/friends/${bob.id}`, { token: alice.token });
    expect(removedAgain.status).toBe(404);
  });

  test("requires authentication", async () => {
    const response = await request("GET", "/friends");
    expect(response.status).toBe(401);
  });
});
