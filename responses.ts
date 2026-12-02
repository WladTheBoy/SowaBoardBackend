import { z } from "@hono/zod-openapi";
import { describeDatabaseError } from "./db/errors";

export const errorSchema = z.object({ error: z.string() });

export function createDatabaseErrorReporter(
  resource: string,
): (operation: string, error: unknown) => void {
  return (operation, error) => {
    console.error(`${resource} ${operation} failed:`, describeDatabaseError(error));
  };
}
