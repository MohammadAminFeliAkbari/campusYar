import "server-only";

import { prisma } from "@/lib/server/prisma";
import { requireRole, type AuthenticatedUser } from "@/modules/auth/authorization";
import { readCache, writeCache } from "@/modules/cache/service";

export async function getStatisticsOverview(user: AuthenticatedUser) {
  requireRole(user, ["SUPERVISOR"]);
  const key = "statistics:overview";
  const cached = readCache<Record<string, unknown>>(key);
  if (cached) return { ...cached, cache: "HIT" as const };
  const [totalRequests, statuses, priorities, activeTechnicians, availableTechnicians, fullCapacityTechnicians, resolution] = await Promise.all([
    prisma.maintenanceRequest.count(),
    prisma.maintenanceRequest.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.maintenanceRequest.groupBy({ by: ["priority"], _count: { _all: true } }),
    prisma.technician.count({ where: { user: { role: "TECHNICIAN" } } }),
    prisma.technician.count({ where: { isAvailable: true, user: { role: "TECHNICIAN" } } }),
    prisma.technician.findMany({
      where: { user: { role: "TECHNICIAN" } },
      select: { id: true, _count: { select: { assignments: { where: { status: { in: ["ASSIGNED", "IN_PROGRESS"] } } } } } },
    }).then((rows) => rows.filter((row) => row._count.assignments >= 3).length),
    prisma.$queryRaw<Array<{ averageResolutionTimeMs: number | null }>>`SELECT AVG(EXTRACT(EPOCH FROM ("resolvedAt" - "createdAt")) * 1000)::float AS "averageResolutionTimeMs" FROM "MaintenanceRequest" WHERE "resolvedAt" IS NOT NULL`,
  ]);
  const averageResolutionTimeMs = resolution[0]?.averageResolutionTimeMs ?? null;
  const result = {
    totalRequests,
    requestsByStatus: Object.fromEntries(statuses.map((row) => [row.status, row._count._all])),
    requestsByPriority: Object.fromEntries(priorities.map((row) => [row.priority, row._count._all])),
    activeTechnicians, availableTechnicians, fullCapacityTechnicians, averageResolutionTimeMs,
  };
  writeCache(key, result);
  return { ...result, cache: "MISS" as const };
}
