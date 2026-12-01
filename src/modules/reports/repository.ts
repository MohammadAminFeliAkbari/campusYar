import "server-only";

import { prisma } from "@/lib/server/prisma";
import { Prisma } from "@/generated/prisma/client";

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
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${input.key}))`);
    const previous = await tx.idempotencyRecord.findUnique({ where: { key: input.key } });
    if (previous && previous.expiresAt > new Date()) {
      if (previous.scope !== input.scope || previous.requestHash !== input.requestHash) return { conflict: true as const };
      if (previous.response) return { conflict: false as const, replay: true as const, report: previous.response as unknown as object };
    }
    if (previous) await tx.idempotencyRecord.delete({ where: { key: input.key } });
    const report = await tx.repairReport.create({ data: {
      maintenanceRequestId: input.maintenanceRequestId,
      authorId: input.authorId,
      summary: input.summary,
      partsUsed: input.partsUsed,
      laborMinutes: input.laborMinutes,
    } });
    const response = {
      ...report,
      createdAt: report.createdAt.toISOString(),
      updatedAt: report.updatedAt.toISOString(),
    };
    await tx.idempotencyRecord.create({ data: {
      key: input.key,
      scope: input.scope,
      requestHash: input.requestHash,
      response: response as unknown as Prisma.InputJsonValue,
      statusCode: 201,
      expiresAt: input.expiresAt,
    } });
    return { conflict: false as const, replay: false as const, report };
  });
}

export function listRepairReports(requestId: string) {
  return prisma.repairReport.findMany({ where: { maintenanceRequestId: requestId }, include: { author: { select: { id: true, name: true } } }, orderBy: { createdAt: "desc" } });
}

export async function cleanupExpiredIdempotencyRecords(now = new Date()) {
  return prisma.idempotencyRecord.deleteMany({ where: { expiresAt: { lte: now } } });
}
