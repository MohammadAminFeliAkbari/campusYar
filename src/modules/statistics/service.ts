import "server-only";

import { prisma } from "@/lib/server/prisma";
import { requireRole, type AuthenticatedUser } from "@/modules/auth/authorization";
import { readCache, writeCache } from "@/modules/cache/service";

export async function getStatisticsOverview(user: AuthenticatedUser) {
  requireRole(user, ["SUPERVISOR"]);
  const key = "statistics:overview";
  const cached = readCache<Record<string, unknown>>(key);
  if (cached) return { ...cached, cache: "HIT" as const };
  const [totalRequests, statuses, priorities, buildings, activeTechnicians, availableTechnicians, fullCapacityTechnicians, resolution] = await Promise.all([
    prisma.maintenanceRequest.count(),
    prisma.maintenanceRequest.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.maintenanceRequest.groupBy({ by: ["priority"], _count: { _all: true } }),
    prisma.maintenanceRequest.groupBy({ by: ["building"], _count: { _all: true }, orderBy: { building: "asc" } }),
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
    requestsByStatus: Object.fromEntries(["OPEN", "ASSIGNED", "IN_PROGRESS", "RESOLVED", "CANCELED"].map((status) => [status, statuses.find((row) => row.status === status)?._count._all ?? 0])),
    requestsByPriority: Object.fromEntries(priorities.map((row) => [row.priority, row._count._all])),
    requestsByBuilding: Object.fromEntries(buildings.map((row) => [row.building, row._count._all])),
    totalOpenRequests: statuses.find((row) => row.status === "OPEN")?._count._all ?? 0,
    totalAssignedRequests: statuses.find((row) => row.status === "ASSIGNED")?._count._all ?? 0,
    totalInProgressRequests: statuses.find((row) => row.status === "IN_PROGRESS")?._count._all ?? 0,
    totalResolvedRequests: statuses.find((row) => row.status === "RESOLVED")?._count._all ?? 0,
    totalCanceledRequests: statuses.find((row) => row.status === "CANCELED")?._count._all ?? 0,
    activeTechnicians, availableTechnicians, fullCapacityTechnicians, techniciansAtCapacity: fullCapacityTechnicians, averageResolutionTimeMs,
  };
  writeCache(key, result);
  return { ...result, cache: "MISS" as const };
}
