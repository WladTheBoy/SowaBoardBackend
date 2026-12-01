// Drizzle wraps driver errors in DrizzleQueryError, so the Postgres error sits somewhere in the cause chain.
export function isUniqueViolation(error: unknown, constraintName: string): boolean {
  let current = error;
  while (typeof current === "object" && current !== null) {
    if (
      "code" in current &&
      current.code === "23505" &&
      "constraint_name" in current &&
      current.constraint_name === constraintName
    ) {
      return true;
    }
    current = "cause" in current ? current.cause : null;
  }
  return false;
}

export function isUsernameConflict(error: unknown): boolean {
  return isUniqueViolation(error, "users_username_unique");
}

export function isEmailConflict(error: unknown): boolean {
  return isUniqueViolation(error, "users_email_unique");
}
