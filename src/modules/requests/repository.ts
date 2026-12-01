import "server-only";

import { prisma } from "@/lib/server/prisma";
import { Prisma } from "@/generated/prisma/client";

const requestInclude = {
  reporter: { select: { id: true, name: true } },
  technician: { include: { user: { select: { id: true, name: true } } } },
  requiredSkills: { include: { skill: { select: { id: true, name: true } } } },
} as const;

export function createRequest(input: {
  reporterId: string;
  title: string;
  description: string;
  building: string;
  room?: string;
  priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
  latitude?: number;
  longitude?: number;
  requiredSkillIds: string[];
}) {
  return prisma.maintenanceRequest.create({
    data: {
      reporterId: input.reporterId,
      title: input.title,
      description: input.description,
      building: input.building,
      room: input.room,
      priority: input.priority,
      latitude: input.latitude,
      longitude: input.longitude,
      requiredSkills: { create: input.requiredSkillIds.map((skillId) => ({ skillId })) },
    },
    include: requestInclude,
  });
}

export function createRequestInTransaction(tx: Prisma.TransactionClient, input: {
  reporterId: string;
  title: string;
  description: string;
  building: string;
  room?: string;
  priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
  latitude?: number;
  longitude?: number;
  requiredSkillIds: string[];
}) {
  return tx.maintenanceRequest.create({
    data: {
      reporterId: input.reporterId, title: input.title, description: input.description, building: input.building,
      room: input.room, priority: input.priority, latitude: input.latitude, longitude: input.longitude,
      requiredSkills: { create: input.requiredSkillIds.map((skillId) => ({ skillId })) },
    },
    include: requestInclude,
  });
}

export async function listRequests(input: {
  where: Prisma.MaintenanceRequestWhereInput;
  page: number;
  pageSize: number;
  sortBy?: "createdAt" | "updatedAt" | "priority" | "status";
  sortOrder?: "asc" | "desc";
}) {
  const [items, total] = await prisma.$transaction([
    prisma.maintenanceRequest.findMany({
      where: input.where,
      include: requestInclude,
      orderBy: { [input.sortBy ?? "createdAt"]: input.sortOrder ?? "desc" },
      skip: (input.page - 1) * input.pageSize,
      take: input.pageSize,
    }),
    prisma.maintenanceRequest.count({ where: input.where }),
  ]);
  return { items, page: input.page, pageSize: input.pageSize, total };
}

export function findRequestForStatus(id: string) {
  return prisma.maintenanceRequest.findUnique({ where: { id }, include: requestInclude });
}

export function findRequestById(id: string) {
  return prisma.maintenanceRequest.findUnique({
    where: { id },
    include: {
      ...requestInclude,
      repairReports: { include: { author: { select: { id: true, name: true } } }, orderBy: { createdAt: "desc" } },
    },
  });
}

export async function updateRequestWithVersion(input: {
  id: string;
  baseVersion: number;
  data: { title?: string; description?: string; building?: string; room?: string | null; priority?: "LOW" | "MEDIUM" | "HIGH" | "URGENT"; latitude?: number | null; longitude?: number | null; requiredSkillIds?: string[] };
}) {
  return prisma.$transaction(async (tx) => {
    const changed = await tx.maintenanceRequest.updateMany({
      where: { id: input.id, version: input.baseVersion, status: { in: ["OPEN", "ASSIGNED"] } },
      data: {
        title: input.data.title,
        description: input.data.description,
        building: input.data.building,
        room: input.data.room,
        priority: input.data.priority,
        latitude: input.data.latitude,
        longitude: input.data.longitude,
        version: { increment: 1 },
      },
    });
    if (!changed.count) return { changed: false as const, latest: await tx.maintenanceRequest.findUnique({ where: { id: input.id }, include: requestInclude }) };
    if (input.data.requiredSkillIds) {
      await tx.maintenanceRequestSkill.deleteMany({ where: { maintenanceRequestId: input.id } });
      if (input.data.requiredSkillIds.length) {
        await tx.maintenanceRequestSkill.createMany({ data: input.data.requiredSkillIds.map((skillId) => ({ maintenanceRequestId: input.id, skillId })) });
      }
    }
    return { changed: true as const, latest: await tx.maintenanceRequest.findUniqueOrThrow({ where: { id: input.id }, include: requestInclude }) };
  });
}

export async function updateStatusWithVersion(input: {
  id: string;
  baseVersion: number;
  status: "IN_PROGRESS" | "RESOLVED" | "CANCELED";
}) {
  return prisma.$transaction(async (tx) => {
    return updateStatusWithVersionInTransaction(tx, input);
  });
}

export async function updateStatusWithVersionInTransaction(tx: Prisma.TransactionClient, input: {
  id: string;
  baseVersion: number;
  status: "IN_PROGRESS" | "RESOLVED" | "CANCELED";
}) {
  const changed = await tx.maintenanceRequest.updateMany({
    where: { id: input.id, version: input.baseVersion },
    data: {
      status: input.status,
      version: { increment: 1 },
      ...(input.status === "RESOLVED" ? { resolvedAt: new Date() } : {}),
      ...(input.status !== "RESOLVED" ? { resolvedAt: null } : {}),
    },
  });
  if (!changed.count) return { conflict: true as const, latest: await tx.maintenanceRequest.findUnique({ where: { id: input.id }, include: requestInclude }) };
  return { conflict: false as const, latest: await tx.maintenanceRequest.findUniqueOrThrow({ where: { id: input.id }, include: requestInclude }) };
}

