import "server-only";

import { prisma } from "@/lib/server/prisma";
import { executeIdempotent } from "@/modules/idempotency/repository";

export function findAssignedRequest(id: string) {
  return prisma.maintenanceRequest.findUnique({
    where: { id },
    select: { id: true, status: true, technician: { select: { userId: true } } },
  });
}

export async function createIdempotentRepairReport(input: {
  key: string;
  scope: string;
  requestHash: string;
  expiresAt: Date;
  maintenanceRequestId: string;
  authorId: string;
  summary: string;
  partsUsed: string[];
  laborMinutes?: number;
}) {
  const result = await executeIdempotent({
    key: input.key,
    scope: input.scope,
    requestHash: input.requestHash,
    expiresAt: input.expiresAt,
    successStatus: 201,
    execute: (tx) => tx.repairReport.create({ data: {
      maintenanceRequestId: input.maintenanceRequestId,
      authorId: input.authorId,
      summary: input.summary,
      partsUsed: input.partsUsed,
      laborMinutes: input.laborMinutes,
    } }),
  });
  if (result.conflict) return { conflict: true as const };
  return { conflict: false as const, replay: result.replay, report: result.response };
}

export function listRepairReports(requestId: string) {
  return prisma.repairReport.findMany({ where: { maintenanceRequestId: requestId }, include: { author: { select: { id: true, name: true } } }, orderBy: { createdAt: "desc" } });
}

export async function cleanupExpiredIdempotencyRecords(now = new Date()) {
  return prisma.idempotencyRecord.deleteMany({ where: { expiresAt: { lte: now } } });
}
