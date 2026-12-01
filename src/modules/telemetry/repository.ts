import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/server/prisma";
import type { TelemetryInput } from "./schemas";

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

export async function recordTelemetry(
  technicianId: string,
  input: TelemetryInput,
  evaluateLocation: (previous: PreviousLocation) => LocationEvaluation,
) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw(Prisma.sql`SELECT id FROM "Technician" WHERE id = ${technicianId} FOR UPDATE`);
    const previous = await tx.technicianLocation.findUnique({ where: { technicianId } });
    const location = evaluateLocation(previous);
    const errors = location.errors;

    const telemetry = await tx.telemetry.create({
      data: {
        technicianId,
        source: "technician-app",
        eventType: "technician.telemetry",
        occurredAt: new Date(input.occurredAt),
        latitude: input.latitude,
        longitude: input.longitude,
        accuracyM: input.accuracyM,
        activityState: input.activityState,
        batteryLevel: input.batteryLevel,
        temperatureC: input.temperatureC,
        locationAccepted: location.accepted,
        validationErrors: errors as Prisma.InputJsonValue,
        payload: {
          latitude: input.latitude,
          longitude: input.longitude,
          accuracyM: input.accuracyM,
          activityState: input.activityState,
          batteryLevel: input.batteryLevel,
          temperatureC: input.temperatureC,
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
  });
}
