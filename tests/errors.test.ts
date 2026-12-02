import { afterAll, describe, expect, test } from "bun:test";
import { inArray } from "drizzle-orm";
import { db } from "../db";
import { describeDatabaseError } from "../db/errors";
import { users } from "../db/schema";

const marker = `secret_${crypto.randomUUID()}`;
const username = `test_claude_${crypto.randomUUID().slice(0, 12)}`;
const createdUserIds: string[] = [];

afterAll(async () => {
  if (createdUserIds.length > 0) {
    await db.delete(users).where(inArray(users.id, createdUserIds));
  }
});

async function failedInsertError(): Promise<unknown> {
  const [created] = await db
    .insert(users)
    .values({ username, email: `${marker}@example.com`, password: marker })
    .returning({ id: users.id });
  createdUserIds.push(created!.id);

  try {
    await db
      .insert(users)
      .values({ username, email: `${marker}2@example.com`, password: marker });
  } catch (error) {
    return error;
  }
  throw new Error("Expected the duplicate insert to fail");
}

describe("describeDatabaseError", () => {
  test("keeps the Postgres code, constraint and SQL but no parameter values", async () => {
    const description = describeDatabaseError(await failedInsertError());

    expect(description).toMatchObject({
      name: "PostgresError",
      code: "23505",
      constraint: "users_username_unique",
      table: "users",
    });
    expect(description.query).toContain('insert into "users"');
    expect(description.message).toBeUndefined();

    const serialized = JSON.stringify(description);
    expect(serialized).not.toContain(marker);
    expect(serialized).not.toContain(username);
    expect(serialized).not.toContain("params");
  });

  test("describes other errors with name, message and stack", () => {
    const description = describeDatabaseError(new TypeError("Something broke"));

    expect(description).toMatchObject({ name: "TypeError", message: "Something broke" });
    expect(description.stack).toContain("TypeError: Something broke");
  });
});
