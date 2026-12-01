import { z, type OpenAPIHonoOptions } from "@hono/zod-openapi";
import type { Env } from "hono";

export const validationErrorSchema = z.object({
  error: z.string(),
  details: z.array(
    z.object({
      path: z.string(),
      message: z.string(),
    }),
  ),
});

export const validationErrorResponse = {
  description: "Invalid request",
  content: { "application/json": { schema: validationErrorSchema } },
};

export const validationHook: NonNullable<OpenAPIHonoOptions<Env>["defaultHook"]> = (
  result,
  c,
) => {
  if (result.success) {
    return;
  }

  return c.json(
    {
      error: "Invalid request",
      details: result.error.issues.map((issue) => ({
        path: issue.path.map(String).join("."),
        message: issue.message,
      })),
    },
    400,
  );
};
