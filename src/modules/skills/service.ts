import "server-only";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/server/prisma";
import { ApiError } from "@/lib/server/api";
import { requireRole, type AuthenticatedUser } from "@/modules/auth/authorization";

export const createSkillSchema = z.object({
  name: z.string().trim().min(1).max(100),
}).strict();

export function listSkills(user: AuthenticatedUser) {
  requireRole(user, ["REPORTER", "TECHNICIAN", "SUPERVISOR"]);
  return prisma.skill.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } });
}

export async function createSkill(user: AuthenticatedUser, input: z.infer<typeof createSkillSchema>) {
  requireRole(user, ["SUPERVISOR"]);
  try {
    return await prisma.skill.create({ data: { name: input.name }, select: { id: true, name: true } });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ApiError(409, "SKILL_ALREADY_EXISTS", "A skill with this name already exists");
    }
    throw error;
  }
}
