// Drizzle wraps driver errors in DrizzleQueryError, so the Postgres error sits somewhere in the cause chain.
export function isUsernameConflict(error: unknown): boolean {
  let current = error;
  while (typeof current === "object" && current !== null) {
    if (
      "code" in current &&
      current.code === "23505" &&
      "constraint_name" in current &&
      current.constraint_name === "users_username_unique"
    ) {
      return true;
    }
    current = "cause" in current ? current.cause : null;
  }
  return false;
}
