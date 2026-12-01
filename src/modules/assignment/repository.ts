import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/server/prisma";

type Tx = Prisma.TransactionClient;

export function withAssignmentTransaction<T>(operation: (tx: Tx) => Promise<T>) {
  return prisma.$transaction(operation, { maxWait: 5_000, timeout: 10_000 });
}

export function getRequestForAssignment(tx: Tx, id: string) {
  return tx.$queryRaw(Prisma.sql`SELECT id FROM "MaintenanceRequest" WHERE id = ${id} FOR UPDATE`).then(() => tx.maintenanceRequest.findUnique({
    where: { id },
    select: {
      id: true,
      version: true,
      status: true,
      priority: true,
      technicianId: true,
      latitude: true,
      longitude: true,
      requiredSkills: { select: { skillId: true } },
    },
  }));
}

export function findAvailableTechnicians(tx: Tx) {
  return tx.technician.findMany({
    where: { isAvailable: true, user: { role: "TECHNICIAN" } },
    include: { skills: { select: { skillId: true } }, location: true },
  });
}

export async function lockTechnicians(tx: Tx, ids: string[]) {
  if (ids.length === 0) return;
  await tx.$queryRaw(Prisma.sql`
    SELECT id FROM "Technician"
    WHERE id IN (${Prisma.join(ids)})
    ORDER BY id
    FOR UPDATE
  `);
}

export async function countOpenJobs(tx: Tx, technicianIds: string[], excludingRequestId?: string) {
  if (technicianIds.length === 0) return new Map<string, number>();
  const counts = await tx.maintenanceRequest.groupBy({
    by: ["technicianId"],
    where: { technicianId: { in: technicianIds }, status: { in: ["ASSIGNED", "IN_PROGRESS"] }, ...(excludingRequestId ? { id: { not: excludingRequestId } } : {}) },
    _count: { _all: true },
  });
  return new Map(counts.flatMap((row) => row.technicianId ? [[row.technicianId, row._count._all] as const] : []));
}

export async function assignIfOpen(tx: Tx, requestId: string, baseVersion: number, technicianId: string, supervisorId: string) {
  return tx.maintenanceRequest.updateMany({
    where: { id: requestId, version: baseVersion, status: { in: ["OPEN", "ASSIGNED"] } },
    data: {
      technicianId,
      assignedByUserId: supervisorId,
      status: "ASSIGNED",
      version: { increment: 1 },
    },
  });
}

export function getAssignedRequest(tx: Tx, id: string) {
  return tx.maintenanceRequest.findUnique({
    where: { id },
    include: {
      reporter: { select: { id: true, name: true } },
      technician: { include: { user: { select: { id: true, name: true } } } },
      requiredSkills: { include: { skill: { select: { id: true, name: true } } } },
    },
  });
}

export type AssignmentTx = Tx;
