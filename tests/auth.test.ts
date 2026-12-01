import { afterAll, describe, expect, test } from "bun:test";
import {
  cleanupTestUsers,
  createTestUser,
  field,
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

function randomUsername(): string {
  return `test_claude_${crypto.randomUUID().slice(0, 12)}`;
}

function register(body: Record<string, unknown>) {
  return request("POST", "/auth/register", { body: { password: crypto.randomUUID(), ...body } });
}

afterAll(async () => {
  await cleanupTestUsers(createdUsers);
});

describe("POST /auth/register", () => {
  test("stores the email trimmed and lowercase", async () => {
    const username = randomUsername();
    const response = await register({ username, email: `  ${username.toUpperCase()}@Example.COM ` });

    expect(response.status).toBe(201);
    const user = field(response.json, "user");
    createdUsers.push({
      id: stringField(user, "id"),
      username,
      email: `${username}@example.com`,
      token: stringField(response.json, "accessToken"),
    });
    expect(field(user, "email")).toBe(`${username}@example.com`);
  });

  test("rejects a missing or invalid email", async () => {
    const missing = await register({ username: randomUsername() });
    expect(missing.status).toBe(400);
    expect(field(missing.json, "details")).toContainEqual({
      path: "email",
      message: expect.any(String),
    });

    const invalid = await register({ username: randomUsername(), email: "not-an-email" });
    expect(invalid.status).toBe(400);
    expect(field(invalid.json, "details")).toContainEqual({
      path: "email",
      message: "Invalid email address",
    });
  });

  test("rejects an email that is already taken, regardless of case", async () => {
    const existing = await newUser();
    const response = await register({
      username: randomUsername(),
      email: existing.email.toUpperCase(),
    });

    expect(response.status).toBe(409);
    expect(response.json).toEqual({ error: "Email already exists" });
  });
});

describe("email visibility", () => {
  test("GET /auth/me returns the own email", async () => {
    const user = await newUser();
    const response = await request("GET", "/auth/me", { token: user.token });

    expect(response.status).toBe(200);
    expect(field(response.json, "email")).toBe(user.email);
  });

  test("GET /users/{id} hides the email of other users", async () => {
    const [alice, bob] = [await newUser(), await newUser()];

    const own = await request("GET", `/users/${alice.id}`, { token: alice.token });
    expect(field(own.json, "email")).toBe(alice.email);

    const foreign = await request("GET", `/users/${bob.id}`, { token: alice.token });
    expect(foreign.status).toBe(200);
    expect(field(foreign.json, "email")).toBeNull();
  });

  test("GET /users only shows the own email", async () => {
    const [alice, bob] = [await newUser(), await newUser()];
    const response = await request("GET", "/users", { token: alice.token });

    expect(response.status).toBe(200);
    expect(response.json).toContainEqual(
      expect.objectContaining({ id: alice.id, email: alice.email }),
    );
    expect(response.json).toContainEqual(expect.objectContaining({ id: bob.id, email: null }));
  });
});

describe("PATCH /users/{id}", () => {
  test("changes the own email and rejects a taken one", async () => {
    const [alice, bob] = [await newUser(), await newUser()];
    const newEmail = `${alice.username}+new@example.com`;

    const changed = await request("PATCH", `/users/${alice.id}`, {
      token: alice.token,
      body: { email: newEmail },
    });
    expect(changed.status).toBe(200);
    expect(field(changed.json, "email")).toBe(newEmail);

    const taken = await request("PATCH", `/users/${alice.id}`, {
      token: alice.token,
      body: { email: bob.email },
    });
    expect(taken.status).toBe(409);
    expect(taken.json).toEqual({ error: "Email already exists" });
  });
});
