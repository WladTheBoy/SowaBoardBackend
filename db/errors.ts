import { DrizzleQueryError } from "drizzle-orm/errors";

// Drizzle wraps driver errors in DrizzleQueryError, so the Postgres error sits somewhere in the cause chain.
function causeChainContains(error: unknown, matches: (candidate: object) => boolean): boolean {
  let current = error;
  while (typeof current === "object" && current !== null) {
    if (matches(current)) {
      return true;
    }
    current = "cause" in current ? current.cause : null;
  }
  return false;
}

export function isUniqueViolation(error: unknown, constraintName: string): boolean {
  return causeChainContains(
    error,
    (candidate) =>
      "code" in candidate &&
      candidate.code === "23505" &&
      "constraint_name" in candidate &&
      candidate.constraint_name === constraintName,
  );
}

export function isForeignKeyViolation(error: unknown): boolean {
  return causeChainContains(error, (candidate) => "code" in candidate && candidate.code === "23503");
}

export function isUsernameConflict(error: unknown): boolean {
  return isUniqueViolation(error, "users_username_unique");
}

export function isEmailConflict(error: unknown): boolean {
  return isUniqueViolation(error, "users_email_unique");
}

function readString(source: object, key: string): string | undefined {
  const value: unknown = Reflect.get(source, key);
  return typeof value === "string" ? value : undefined;
}

/**
 * Safe-to-log summary of an error. Uses an allowlist: query parameters, the DrizzleQueryError
 * message (which embeds them), and the Postgres `message` and `detail` fields (which can echo
 * offending values, e.g. invalid input syntax) are never included.
 */
export function describeDatabaseError(error: unknown): Record<string, string> {
  let query: string | undefined;
  let innermost: object | undefined;
  let current: unknown = error;
  while (typeof current === "object" && current !== null) {
    if (current instanceof DrizzleQueryError) {
      query = current.query;
    } else {
      innermost = current;
    }
    current = "cause" in current ? current.cause : null;
  }

  if (innermost === undefined) {
    return query === undefined
      ? { message: typeof error === "string" ? error : "Unknown error" }
      : { query };
  }

  const isPostgresError = readString(innermost, "severity") !== undefined;
  const fields = {
    name: readString(innermost, "name"),
    message: isPostgresError ? undefined : readString(innermost, "message"),
    code: readString(innermost, "code"),
    severity: readString(innermost, "severity"),
    constraint: readString(innermost, "constraint_name"),
    table: readString(innermost, "table_name"),
    column: readString(innermost, "column_name"),
    query,
    stack: isPostgresError ? undefined : readString(innermost, "stack"),
  };
  return Object.fromEntries(
    Object.entries(fields).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
}
