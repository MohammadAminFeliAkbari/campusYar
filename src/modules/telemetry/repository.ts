import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/server/prisma";
import type { TelemetryInput } from "./schemas";
type Tx = Prisma.TransactionClient;

export type PreviousLocation = {
  latitude: Prisma.Decimal;
  longitude: Prisma.Decimal;
  accuracyM: number;
  recordedAt: Date;
} | null;

export type LocationEvaluation = {
  accepted: boolean;
  errors: string[];
};

export function listTechnicianTelemetry(technicianId: string, take = 100) {
  return prisma.telemetry.findMany({ where: { technicianId }, orderBy: { occurredAt: "desc" }, take });
}

export async function recordTelemetry(
  technicianId: string,
  input: TelemetryInput,
  evaluateLocation: (previous: PreviousLocation) => LocationEvaluation,
) {
  return prisma.$transaction((tx) => recordTelemetryInTransaction(tx, technicianId, input, evaluateLocation));
}

export async function recordTelemetryInTransaction(
  tx: Tx,
  technicianId: string,
  input: TelemetryInput,
  evaluateLocation: (previous: PreviousLocation) => LocationEvaluation,
) {
    await tx.$queryRaw(Prisma.sql`SELECT id FROM "Technician" WHERE id = ${technicianId} FOR UPDATE`);
    const previous = await tx.technicianLocation.findUnique({ where: { technicianId } });
    const location = evaluateLocation(previous);
    const errors = location.errors;

    const telemetry = await tx.telemetry.create({
      data: {
        technicianId,
        maintenanceRequestId: input.maintenanceRequestId,
        source: input.source ?? "technician-app",
        eventType: input.eventType ?? "technician.telemetry",
        occurredAt: new Date(input.occurredAt),
        latitude: input.latitude,
        longitude: input.longitude,
        accuracyM: input.accuracyM,
        activityState: input.activityState,
        batteryLevel: input.batteryLevel ?? null,
        temperatureC: input.temperatureC ?? null,
        locationAccepted: location.accepted,
        validationErrors: errors as Prisma.InputJsonValue,
        payload: {
          ...(input.payload ?? {}),
          latitude: input.latitude,
          longitude: input.longitude,
          accuracyM: input.accuracyM,
          activityState: input.activityState,
          ...(input.batteryLevel !== undefined ? { batteryLevel: input.batteryLevel } : {}),
          ...(input.temperatureC !== undefined ? { temperatureC: input.temperatureC } : {}),
        },
      },
      select: { id: true, receivedAt: true },
    });

    if (location.accepted) {
      await tx.technicianLocation.upsert({
        where: { technicianId },
        create: {
          technicianId,
          latitude: input.latitude,
          longitude: input.longitude,
          accuracyM: input.accuracyM,
          activityState: input.activityState,
          recordedAt: new Date(input.occurredAt),
        },
        update: {
          latitude: input.latitude,
          longitude: input.longitude,
          accuracyM: input.accuracyM,
          activityState: input.activityState,
          recordedAt: new Date(input.occurredAt),
        },
      });
    }

    return { telemetry, locationAccepted: location.accepted, validationErrors: errors };
}
