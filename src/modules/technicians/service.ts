import "server-only";

import { z } from "zod";
import { prisma } from "@/lib/server/prisma";
import { Prisma } from "@/generated/prisma/client";
import { ApiError } from "@/lib/server/api";
import { requireRole, type AuthenticatedUser } from "@/modules/auth/authorization";
import { invalidateCache } from "@/modules/cache/service";

export const technicianIdSchema = z.string().min(1);
export const availabilitySchema = z.object({ isAvailable: z.boolean() }).strict();
export const skillsSchema = z.object({ skillIds: z.array(z.string().min(1)).max(50) }).strict().refine((v) => new Set(v.skillIds).size === v.skillIds.length);

export async function listTechnicians(user: AuthenticatedUser) {
  requireRole(user, ["SUPERVISOR"]);
  return prisma.technician.findMany({ where: { user: { role: "TECHNICIAN" } }, select: {
    id: true, isAvailable: true, user: { select: { id: true, name: true, email: true } },
    skills: { include: { skill: { select: { id: true, name: true } } } }, location: true,
    _count: { select: { assignments: { where: { status: { in: ["ASSIGNED", "IN_PROGRESS"] } } } } },
  }, orderBy: { user: { name: "asc" } } });
}

export async function getTechnician(user: AuthenticatedUser, id: string) {
  if (user.role !== "SUPERVISOR" && user.technicianId !== id) throw new ApiError(403, "FORBIDDEN", "You cannot view this technician profile");
  const technician = await prisma.technician.findUnique({ where: { id }, include: {
    user: { select: { id: true, name: true } }, skills: { include: { skill: true } }, location: true,
  } });
  if (!technician) throw new ApiError(404, "TECHNICIAN_NOT_FOUND", "Technician was not found");
  return technician;
}

export async function updateAvailability(user: AuthenticatedUser, id: string, input: z.infer<typeof availabilitySchema>) {
  if (user.role !== "SUPERVISOR" && (user.role !== "TECHNICIAN" || user.technicianId !== id)) {
    throw new ApiError(403, "FORBIDDEN", "You can only change your own availability");
  }
  const updated = await prisma.technician.updateMany({ where: { id }, data: { isAvailable: input.isAvailable } });
  if (!updated.count) throw new ApiError(404, "TECHNICIAN_NOT_FOUND", "Technician was not found");
  invalidateCache("statistics:");
  return prisma.technician.findUnique({ where: { id }, select: { id: true, isAvailable: true } });
}

export async function updateSkills(user: AuthenticatedUser, id: string, input: z.infer<typeof skillsSchema>) {
  requireRole(user, ["SUPERVISOR"]);
  try {
    return await prisma.$transaction(async (tx) => {
      await tx.$queryRaw(Prisma.sql`SELECT id FROM "Technician" WHERE id = ${id} FOR UPDATE`);
      const exists = await tx.technician.findUnique({ where: { id }, select: { id: true } });
      if (!exists) throw new ApiError(404, "TECHNICIAN_NOT_FOUND", "Technician was not found");
      await tx.technicianSkill.deleteMany({ where: { technicianId: id } });
      if (input.skillIds.length) await tx.technicianSkill.createMany({ data: input.skillIds.map((skillId) => ({ technicianId: id, skillId })) });
      return tx.technician.findUnique({ where: { id }, include: { skills: { include: { skill: true } } } });
    });
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(422, "UNKNOWN_SKILL", "One or more skill IDs do not exist");
  }
}

export async function addSkills(user: AuthenticatedUser, id: string, input: z.infer<typeof skillsSchema>) {
  requireRole(user, ["SUPERVISOR"]);
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw(Prisma.sql`SELECT id FROM "Technician" WHERE id = ${id} FOR UPDATE`);
    const technician = await tx.technician.findUnique({ where: { id }, select: { id: true } });
    if (!technician) throw new ApiError(404, "TECHNICIAN_NOT_FOUND", "Technician was not found");
    const existingSkills = input.skillIds.length
      ? await tx.skill.findMany({ where: { id: { in: input.skillIds } }, select: { id: true } })
      : [];
    if (existingSkills.length !== input.skillIds.length) throw new ApiError(422, "UNKNOWN_SKILL", "One or more skill IDs do not exist");
    if (input.skillIds.length) {
      await tx.technicianSkill.createMany({ data: input.skillIds.map((skillId) => ({ technicianId: id, skillId })), skipDuplicates: true });
    }
    return tx.technician.findUnique({ where: { id }, include: { skills: { include: { skill: true } } } });
  });
}

export async function getTechnicianAssignments(user: AuthenticatedUser, id: string) {
  if (user.role !== "SUPERVISOR" && user.technicianId !== id) throw new ApiError(403, "FORBIDDEN", "You cannot view these assignments");
  const technician = await prisma.technician.findUnique({ where: { id }, select: { id: true } });
  if (!technician) throw new ApiError(404, "TECHNICIAN_NOT_FOUND", "Technician was not found");
  return prisma.maintenanceRequest.findMany({ where: { technicianId: id }, orderBy: { updatedAt: "desc" } });
}
