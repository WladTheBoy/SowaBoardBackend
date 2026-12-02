import { and, eq, exists, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { db } from "../db";
import { projectMembers, type ProjectMemberRole } from "./schema";

/**
 * Condition for `where` clauses: the user is a member of the given project.
 * Pass a column (for example `tickets.projectId`) to correlate with the outer query.
 */
export function isProjectMember(project: AnyPgColumn | string, userId: string): SQL {
  return exists(
    db
      .select({ projectId: projectMembers.projectId })
      .from(projectMembers)
      .where(and(eq(projectMembers.projectId, project), eq(projectMembers.userId, userId))),
  );
}

export async function getProjectRole(
  projectId: string,
  userId: string,
): Promise<ProjectMemberRole | null> {
  const [membership] = await db
    .select({ role: projectMembers.role })
    .from(projectMembers)
    .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)))
    .limit(1);
  return membership?.role ?? null;
}
