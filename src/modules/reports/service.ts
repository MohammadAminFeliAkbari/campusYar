import "server-only";

import { ApiError } from "@/lib/server/api";
import type { AuthenticatedUser } from "@/modules/auth/authorization";
import { requireRole } from "@/modules/auth/authorization";
import { createHash } from "node:crypto";
import { invalidateCache } from "@/modules/cache/service";
import type { RepairReportInput } from "./schemas";
import * as reports from "./repository";

export async function submitRepairReport(user: AuthenticatedUser, requestId: string, input: RepairReportInput, idempotencyKey: string) {
  requireRole(user, ["TECHNICIAN"]);
  if (!user.technicianId) throw new ApiError(403, "FORBIDDEN", "This account has no technician profile");
  const assigned = await reports.findAssignedRequest(requestId);
  if (!assigned) throw new ApiError(404, "REQUEST_NOT_FOUND", "Maintenance request was not found");
  if (assigned.technician?.userId !== user.id) {
    throw new ApiError(403, "FORBIDDEN", "Only the assigned technician can report on this request");
  }
  if (assigned.status === "CLOSED" || assigned.status === "CANCELLED") {
    throw new ApiError(409, "REQUEST_NOT_REPORTABLE", "Closed or cancelled requests cannot receive repair reports");
  }
  if (!idempotencyKey || idempotencyKey.length > 200) throw new ApiError(400, "IDEMPOTENCY_KEY_REQUIRED", "A valid Idempotency-Key header is required");
  const requestHash = createHash("sha256").update(JSON.stringify(input)).digest("hex");
  const result = await reports.createIdempotentRepairReport({
    key: idempotencyKey,
    scope: `repair-report:${requestId}:${user.id}`,
    requestHash,
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    maintenanceRequestId: requestId,
    authorId: user.id,
    ...input,
  });
  if (result.conflict) throw new ApiError(409, "IDEMPOTENCY_KEY_REUSED", "This Idempotency-Key was already used with a different request");
  invalidateCache("request-list:");
  return result.report;
}

export async function getRepairReports(user: AuthenticatedUser, requestId: string) {
  const assigned = await reports.findAssignedRequest(requestId);
  if (!assigned) throw new ApiError(404, "REQUEST_NOT_FOUND", "Maintenance request was not found");
  if (user.role === "REPORTER" || user.role === "TECHNICIAN") {
    if (user.role === "TECHNICIAN" && assigned.technician?.userId !== user.id) throw new ApiError(403, "FORBIDDEN", "This request is not assigned to you");
    if (user.role === "REPORTER") {
      const request = await import("@/modules/requests/repository").then((module) => module.findRequestForStatus(requestId));
      if (request?.reporterId !== user.id) throw new ApiError(403, "FORBIDDEN", "You do not own this request");
    }
  } else if (user.role !== "SUPERVISOR") throw new ApiError(403, "FORBIDDEN", "Your role cannot view reports");
  return reports.listRepairReports(requestId);
}
