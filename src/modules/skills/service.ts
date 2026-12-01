import "server-only";
import { prisma } from "@/lib/server/prisma";
import { requireRole, type AuthenticatedUser } from "@/modules/auth/authorization";

export function listSkills(user: AuthenticatedUser) {
  requireRole(user, ["REPORTER", "TECHNICIAN", "SUPERVISOR"]);
  return prisma.skill.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } });
}
