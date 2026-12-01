import "server-only";

import { ApiError } from "@/lib/server/api";
import type { AuthenticatedUser } from "@/modules/auth/authorization";
import { requireRole } from "@/modules/auth/authorization";
import * as requests from "./repository";
import type { CreateMaintenanceRequestInput } from "./schemas";
import type { z } from "zod";
import { requestListQuerySchema, updateRequestStatusSchema } from "./schemas";
import { updateRequestSchema } from "./schemas";
import { runIdempotent } from "@/modules/idempotency/service";
import { Prisma } from "@/generated/prisma/client";
import { readCache, writeCache, invalidateCache } from "@/modules/cache/service";

export async function createMaintenanceRequest(user: AuthenticatedUser, input: CreateMaintenanceRequestInput, idempotencyKey?: string) {
  requireRole(user, ["REPORTER", "SUPERVISOR"]);
  try {
    const data = { ...input, reporterId: user.id };
    const created = idempotencyKey
      ? (await runIdempotent({
        key: idempotencyKey, scope: "request-create:" + user.id, payload: data, successStatus: 201,
        execute: (tx) => requests.createRequestInTransaction(tx, data),
      })).value
      : await requests.createRequest(data);
    invalidateCache("request-list:");
    invalidateCache("statistics:");
    return created;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
      throw new ApiError(422, "UNKNOWN_SKILL", "One or more required skills do not exist");
    }
    throw error;
  }
}

export async function listMaintenanceRequests(
  user: AuthenticatedUser,
  filters: z.infer<typeof requestListQuerySchema>,
) {
  const where: Prisma.MaintenanceRequestWhereInput = {
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.priority ? { priority: filters.priority } : {}),
    ...(filters.building ? { building: { equals: filters.building, mode: "insensitive" } } : {}),
    ...(filters.search ? { OR: ["title", "description", "building", "room"].map((field) => ({ [field]: { contains: filters.search, mode: "insensitive" as const } })) } : {}),
    ...(filters.createdFrom || filters.createdTo ? { createdAt: { ...(filters.createdFrom ? { gte: new Date(filters.createdFrom) } : {}), ...(filters.createdTo ? { lte: new Date(filters.createdTo) } : {}) } } : {}),
  };

  if (user.role === "REPORTER") where.reporterId = user.id;
  else if (user.role === "TECHNICIAN") {
    if (!user.technicianId) return { items: [], page: filters.page, pageSize: filters.pageSize, total: 0 };
    where.technicianId = user.technicianId;
  } else if (user.role !== "SUPERVISOR") {
    throw new ApiError(403, "FORBIDDEN", "Your role cannot list maintenance requests");
  }
  if (user.role === "SUPERVISOR") {
    if (filters.technicianId) where.technicianId = filters.technicianId;
    if (filters.reporterId) where.reporterId = filters.reporterId;
  }

  const key = `request-list:${user.role}:${user.id}:${JSON.stringify(filters)}`;
  const cached = readCache<Awaited<ReturnType<typeof requests.listRequests>>>(key);
  if (cached) return { ...cached, cache: "HIT" as const };
  const result = await requests.listRequests({ where, page: filters.page, pageSize: filters.pageSize, sortBy: filters.sortBy, sortOrder: filters.sortOrder });
  writeCache(key, result);
  return { ...result, cache: "MISS" as const };
}

export async function getMaintenanceRequest(user: AuthenticatedUser, id: string) {
  const request = await requests.findRequestById(id);
  if (!request) throw new ApiError(404, "REQUEST_NOT_FOUND", "Maintenance request was not found");
  if (user.role === "REPORTER" && request.reporterId !== user.id) throw new ApiError(403, "FORBIDDEN", "You do not own this request");
  if (user.role === "TECHNICIAN" && request.technicianId !== user.technicianId) throw new ApiError(403, "FORBIDDEN", "This request is not assigned to you");
  if (!["REPORTER", "TECHNICIAN", "SUPERVISOR"].includes(user.role)) throw new ApiError(403, "FORBIDDEN", "Your role cannot view requests");
  return request;
}

export async function editMaintenanceRequest(user: AuthenticatedUser, id: string, input: z.infer<typeof updateRequestSchema>) {
  const existing = await requests.findRequestForStatus(id);
  if (!existing) throw new ApiError(404, "REQUEST_NOT_FOUND", "Maintenance request was not found");
  if (user.role === "REPORTER" && existing.reporterId !== user.id) throw new ApiError(403, "FORBIDDEN", "You do not own this request");
  if (!["REPORTER", "SUPERVISOR"].includes(user.role)) throw new ApiError(403, "FORBIDDEN", "Your role cannot edit this request");
  if (existing.version !== input.baseVersion) throw versionConflict(existing, input.baseVersion);
  if (existing.status !== "OPEN") {
    throw new ApiError(409, "REQUEST_NOT_EDITABLE", "Only open requests can be edited");
  }
  const { baseVersion, ...data } = input;
  try {
    const result = await requests.updateRequestWithVersion({ id, baseVersion, data });
    if (!result.changed) {
      if (!result.latest) throw new ApiError(404, "REQUEST_NOT_FOUND", "Maintenance request was not found");
      if (result.latest.version !== baseVersion) throw versionConflict(result.latest, baseVersion);
      throw new ApiError(409, "REQUEST_NOT_EDITABLE", "The request can no longer be edited", { latest: result.latest, latestVersion: result.latest.version, baseVersion, conflict: { kind: "STATE_CHANGED" } });
    }
    invalidateCache("request-list:");
    invalidateCache("statistics:");
    return result.latest;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") throw new ApiError(422, "UNKNOWN_SKILL", "One or more required skills do not exist");
    throw error;
  }
}

export function canTransitionStatus(role: AuthenticatedUser["role"], current: string, next: string) {
  if (role === "REPORTER") return current === "OPEN" && next === "CANCELED";
  if (role === "TECHNICIAN") return (current === "ASSIGNED" && next === "IN_PROGRESS") || (current === "IN_PROGRESS" && next === "RESOLVED");
  if (role === "SUPERVISOR") {
    const allowed: Record<string, string[]> = {
      OPEN: ["CANCELED"],
      ASSIGNED: ["CANCELED"],
      IN_PROGRESS: ["CANCELED"],
      RESOLVED: [],
      CANCELED: [],
    };
    return allowed[current]?.includes(next) ?? false;
  }
  return false;
}

function versionConflict(latest: { version: number }, baseVersion: number) {
  return new ApiError(409, "VERSION_CONFLICT", "The request changed since it was loaded", {
    latest, latestVersion: latest.version, baseVersion, conflict: { kind: "VERSION_MISMATCH" },
  });
}

export async function updateMaintenanceRequestStatus(
  user: AuthenticatedUser,
  id: string,
  input: z.infer<typeof updateRequestStatusSchema>,
  idempotencyKey?: string,
) {
  const existing = await requests.findRequestForStatus(id);
  if (!existing) throw new ApiError(404, "REQUEST_NOT_FOUND", "Maintenance request was not found");

  if (user.role === "REPORTER") {
    if (existing.reporterId !== user.id) throw new ApiError(403, "FORBIDDEN", "You do not own this request");
  } else if (user.role === "TECHNICIAN") {
    if (existing.technicianId !== user.technicianId || !user.technicianId) {
      throw new ApiError(403, "FORBIDDEN", "This request is not assigned to you");
    }
  } else if (user.role === "SUPERVISOR") {
    // Supervisors may perform permitted lifecycle transitions below.
  } else {
    throw new ApiError(403, "FORBIDDEN", "Your role cannot update request status");
  }

  const execute = async (tx: Prisma.TransactionClient) => {
    if (existing.version !== input.baseVersion) throw versionConflict(existing, input.baseVersion);
    if (!canTransitionStatus(user.role, existing.status, input.status)) {
      throw new ApiError(409, "INVALID_TRANSITION", `Cannot change ${existing.status} to ${input.status}`, { latest: existing });
    }
    const changed = await requests.updateStatusWithVersionInTransaction(tx, { id, baseVersion: input.baseVersion, status: input.status });
    if (changed.conflict) {
      if (!changed.latest) throw new ApiError(404, "REQUEST_NOT_FOUND", "Maintenance request was not found");
      if (changed.latest.version !== input.baseVersion) throw versionConflict(changed.latest, input.baseVersion);
      throw new ApiError(409, "INVALID_TRANSITION", "The request state no longer permits this transition", { latest: changed.latest, latestVersion: changed.latest.version, baseVersion: input.baseVersion, conflict: { kind: "STATE_CHANGED" } });
    }
    return changed.latest;
  };
  let latest;
  if (idempotencyKey) {
    latest = (await runIdempotent({
      key: idempotencyKey, scope: "request-status:" + user.id + ":" + id, payload: { requestId: id, input }, execute,
    })).value
  } else {
    if (existing.version !== input.baseVersion) throw versionConflict(existing, input.baseVersion);
    if (!canTransitionStatus(user.role, existing.status, input.status)) {
      throw new ApiError(409, "INVALID_TRANSITION", `Cannot change ${existing.status} to ${input.status}`, { latest: existing });
    }
    const result = await requests.updateStatusWithVersion({ id, baseVersion: input.baseVersion, status: input.status });
    if (result.conflict) {
      if (!result.latest) throw new ApiError(404, "REQUEST_NOT_FOUND", "Maintenance request was not found");
      if (result.latest.version !== input.baseVersion) throw versionConflict(result.latest, input.baseVersion);
      throw new ApiError(409, "INVALID_TRANSITION", "The request state no longer permits this transition", { latest: result.latest, latestVersion: result.latest.version, baseVersion: input.baseVersion, conflict: { kind: "STATE_CHANGED" } });
    }
    latest = result.latest;
  }
  invalidateCache("request-list:");
  invalidateCache("statistics:");
  return latest;
}

