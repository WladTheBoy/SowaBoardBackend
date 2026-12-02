import { afterAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { DEFAULT_ACCENT_COLOR, DEFAULT_THEME_COLOR, users } from "../db/schema";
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

afterAll(async () => {
  await cleanupTestUsers(createdUsers);
});

describe("user colors", () => {
  test("new users get the default colors in register, login and /auth/me", async () => {
    const username = `test_claude_${crypto.randomUUID().slice(0, 12)}`;
    const password = crypto.randomUUID();
    const registered = await request("POST", "/auth/register", {
      body: { username, email: `${username}@example.com`, password },
    });
    expect(registered.status).toBe(201);
    const registeredUser = field(registered.json, "user");
    const token = stringField(registered.json, "accessToken");
    createdUsers.push({
      id: stringField(registeredUser, "id"),
      username,
      email: `${username}@example.com`,
      token,
    });
    expect(field(registeredUser, "themeColor")).toBe(DEFAULT_THEME_COLOR);
    expect(field(registeredUser, "accentColor")).toBe(DEFAULT_ACCENT_COLOR);

    const login = await request("POST", "/auth/login", { body: { username, password } });
    expect(login.status).toBe(200);
    expect(field(field(login.json, "user"), "themeColor")).toBe(DEFAULT_THEME_COLOR);
    expect(field(field(login.json, "user"), "accentColor")).toBe(DEFAULT_ACCENT_COLOR);

    const me = await request("GET", "/auth/me", { token });
    expect(me.status).toBe(200);
    expect(field(me.json, "themeColor")).toBe(DEFAULT_THEME_COLOR);
    expect(field(me.json, "accentColor")).toBe(DEFAULT_ACCENT_COLOR);
  });

  test("a user can change their own colors, stored lowercase", async () => {
    const user = await newUser();
    const response = await request("PATCH", `/users/${user.id}`, {
      token: user.token,
      body: { themeColor: " #AABBCC ", accentColor: "#112233" },
    });

    expect(response.status).toBe(200);
    expect(field(response.json, "themeColor")).toBe("#aabbcc");
    expect(field(response.json, "accentColor")).toBe("#112233");

    const me = await request("GET", "/auth/me", { token: user.token });
    expect(field(me.json, "themeColor")).toBe("#aabbcc");
    expect(field(me.json, "accentColor")).toBe("#112233");
  });

  test("changing one color leaves the other untouched", async () => {
    const user = await newUser();
    const response = await request("PATCH", `/users/${user.id}`, {
      token: user.token,
      body: { accentColor: "#445566" },
    });

    expect(response.status).toBe(200);
    expect(field(response.json, "themeColor")).toBe(DEFAULT_THEME_COLOR);
    expect(field(response.json, "accentColor")).toBe("#445566");
  });

  test("rejects values that are not #rrggbb", async () => {
    const user = await newUser();
    for (const value of ["red", "#fff", "#12345g", "aabbcc", "#aabbccdd", ""]) {
      const response = await request("PATCH", `/users/${user.id}`, {
        token: user.token,
        body: { themeColor: value },
      });
      expect(response.status).toBe(400);
    }
  });

  test("another user cannot change the colors, an admin can", async () => {
    const owner = await newUser();
    const other = await newUser();
    const admin = await newUser();
    await db.update(users).set({ role: "admin" }).where(eq(users.id, admin.id));

    const forbidden = await request("PATCH", `/users/${owner.id}`, {
      token: other.token,
      body: { themeColor: "#000000" },
    });
    expect(forbidden.status).toBe(403);

    const allowed = await request("PATCH", `/users/${owner.id}`, {
      token: admin.token,
      body: { themeColor: "#000000" },
    });
    expect(allowed.status).toBe(200);
    expect(field(allowed.json, "themeColor")).toBe("#000000");
  });

  test("GET /users/{id} includes the colors", async () => {
    const user = await newUser();
    const viewer = await newUser();
    const response = await request("GET", `/users/${user.id}`, { token: viewer.token });

    expect(response.status).toBe(200);
    expect(field(response.json, "themeColor")).toBe(DEFAULT_THEME_COLOR);
    expect(field(response.json, "accentColor")).toBe(DEFAULT_ACCENT_COLOR);
  });
});
