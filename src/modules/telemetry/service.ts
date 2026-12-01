import "server-only";

import { ApiError } from "@/lib/server/api";
import type { AuthenticatedUser } from "@/modules/auth/authorization";
import { requireRole } from "@/modules/auth/authorization";
import { runIdempotent } from "@/modules/idempotency/service";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/server/prisma";
import { distanceMeters } from "@/modules/assignment/service";
import * as telemetry from "./repository";
import type { TelemetryInput } from "./schemas";

const MAX_GROUND_SPEED_METERS_PER_SECOND = Number(process.env.TELEMETRY_MAX_SPEED_MPS ?? 55);
const MAX_LOCATION_ACCURACY_M = Number(process.env.TELEMETRY_MAX_ACCURACY_M ?? 100);

export async function ingestTechnicianTelemetry(user: AuthenticatedUser, input: TelemetryInput, idempotencyKey?: string) {
  requireRole(user, ["TECHNICIAN"]);
  if (!user.technicianId) throw new ApiError(403, "FORBIDDEN", "This account has no technician profile");

  const evaluateLocation = (previous: telemetry.PreviousLocation) => {
    const errors: string[] = [];
    const occurredAt = new Date(input.occurredAt);
    const now = Date.now();
    const eventAge = now - occurredAt.getTime();
    if (eventAge < -2 * 60_000 || eventAge > 24 * 60 * 60_000) errors.push("timestamp_out_of_window");
    if (input.latitude < -90 || input.latitude > 90 || input.longitude < -180 || input.longitude > 180) errors.push("coordinates_out_of_range");
    if (input.accuracyM < 0 || input.accuracyM > MAX_LOCATION_ACCURACY_M) errors.push("gps_accuracy_out_of_range");
    if (input.activityState === "MISSING_DATA" || input.activityState === "OFFLINE") errors.push("activity_state_not_location_reliable");

    if (previous) {
      const elapsedSeconds = (occurredAt.getTime() - previous.recordedAt.getTime()) / 1000;
      if (elapsedSeconds <= 0) {
        errors.push("gps_timestamp_not_newer");
      } else {
        const meters = distanceMeters(
          { latitude: Number(previous.latitude), longitude: Number(previous.longitude) },
          { latitude: input.latitude, longitude: input.longitude },
        );
        if (meters / elapsedSeconds > MAX_GROUND_SPEED_METERS_PER_SECOND) errors.push("suspicious_gps_jump");
      }
    }

    const clientValidation = input.payload?.localValidation;
    if (clientValidation && typeof clientValidation === "object" && !Array.isArray(clientValidation)) {
      const local = clientValidation as { accepted?: unknown; reasons?: unknown };
      if (local.accepted === false) errors.push("client_reported_invalid_gps");
      if (Array.isArray(local.reasons)) errors.push(...local.reasons.filter((reason): reason is string => typeof reason === "string").slice(0, 20).map((reason) => `client_${reason}`));
    }
    const occurred = new Date(input.occurredAt).getTime();
    if (Date.now() - occurred > 24 * 60 * 60_000) errors.push("historical_timestamp_not_current_location");
    const locationAccepted = errors.length === 0;
    if (input.batteryLevel != null && (input.batteryLevel < 0 || input.batteryLevel > 100)) errors.push("battery_level_out_of_range");
    if (input.temperatureC != null && (input.temperatureC < -40 || input.temperatureC > 85)) errors.push("temperature_out_of_range");
    return { accepted: locationAccepted, errors };
  };
  if (!idempotencyKey) return telemetry.recordTelemetry(user.technicianId, input, evaluateLocation);
  return (await runIdempotent({
    key: idempotencyKey, scope: "telemetry:" + user.id + ":" + user.technicianId, payload: input,
    execute: (tx: Prisma.TransactionClient) => telemetry.recordTelemetryInTransaction(tx, user.technicianId!, input, evaluateLocation),
  })).value;
}

export async function ingestTechnicianTelemetryBatch(user: AuthenticatedUser, events: TelemetryInput[], idempotencyKey?: string) {
  if (events.length < 1 || events.length > 100) throw new ApiError(400, "INVALID_BATCH_SIZE", "Telemetry batches must contain between 1 and 100 events");
  const results = [];
  if (idempotencyKey && idempotencyKey.length > 180) throw new ApiError(400, "INVALID_IDEMPOTENCY_KEY", "Batch Idempotency-Key must be 180 characters or fewer");
  for (let index = 0; index < events.length; index++) results.push(await ingestTechnicianTelemetry(user, events[index]!, idempotencyKey ? idempotencyKey + ":" + index : undefined));
  return { received: results.length, results };
}

export async function getMyTelemetry(user: AuthenticatedUser) {
  requireRole(user, ["TECHNICIAN"]);
  if (!user.technicianId) throw new ApiError(403, "FORBIDDEN", "This account has no technician profile");
  return telemetry.listTechnicianTelemetry(user.technicianId);
}

export async function getTechnicianTelemetry(user: AuthenticatedUser, technicianId: string) {
  if (user.role !== "SUPERVISOR" && user.technicianId !== technicianId) throw new ApiError(403, "FORBIDDEN", "You cannot view this technician's telemetry");
  const technician = await prisma.technician.findUnique({ where: { id: technicianId }, select: { id: true } });
  if (!technician) throw new ApiError(404, "TECHNICIAN_NOT_FOUND", "Technician was not found");
  return telemetry.listTechnicianTelemetry(technicianId);
}
