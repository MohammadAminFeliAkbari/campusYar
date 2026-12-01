import "server-only";

import { prisma } from "@/lib/server/prisma";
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

export function isRole(role: UserRole, allowed: readonly UserRole[]) {
  return allowed.includes(role);
}