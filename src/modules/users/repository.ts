import "server-only";

import { prisma } from "@/lib/server/prisma";
import { Prisma } from "@/generated/prisma/client";
import type { UserRole } from "@/generated/prisma/client";

export function findUserByEmail(email: string) {
  return prisma.user.findUnique({ where: { email } });
}

export function createReporter(data: { email: string; name: string; passwordHash: string }) {
  return prisma.user.create({ data: { ...data, role: "REPORTER" } });
}

export function findAuthUser(id: string) {
  return prisma.user.findUnique({
    where: { id },
    select: { id: true, email: true, name: true, role: true, technician: { select: { id: true } } },
  });
}

export function findTechnicianId(userId: string) {
  return prisma.technician.findUnique({ where: { userId }, select: { id: true } });
}

export function promoteReporterToTechnician(userId: string) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw(Prisma.sql`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`);
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, name: true, role: true, technician: { select: { id: true, isAvailable: true } } },
    });
    if (!user) return { kind: "NOT_FOUND" as const };
    if (user.role === "TECHNICIAN" && user.technician) return { kind: "UNCHANGED" as const, user, technician: user.technician };
    if (user.role !== "REPORTER") return { kind: "INVALID_ROLE" as const, role: user.role };

    const updated = await tx.user.updateMany({ where: { id: userId, role: "REPORTER" }, data: { role: "TECHNICIAN" } });
    if (updated.count !== 1) return { kind: "INVALID_ROLE" as const, role: user.role };
    const technician = await tx.technician.create({ data: { userId }, select: { id: true, isAvailable: true } });
    return {
      kind: "PROMOTED" as const,
      user: { id: user.id, email: user.email, name: user.name, role: "TECHNICIAN" as const },
      technician,
    };
  });
}

export function isRole(role: UserRole, allowed: readonly UserRole[]) {
  return allowed.includes(role);
}
