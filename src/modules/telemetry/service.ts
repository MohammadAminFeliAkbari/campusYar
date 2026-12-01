import "server-only";

import { ApiError } from "@/lib/server/api";
import type { AuthenticatedUser } from "@/modules/auth/authorization";
import { requireRole } from "@/modules/auth/authorization";
import { distanceMeters } from "@/modules/assignment/service";
import * as telemetry from "./repository";
import type { TelemetryInput } from "./schemas";

const MAX_GROUND_SPEED_METERS_PER_SECOND = Number(process.env.TELEMETRY_MAX_SPEED_MPS ?? 55);
const MAX_LOCATION_ACCURACY_M = Number(process.env.TELEMETRY_MAX_ACCURACY_M ?? 100);

export async function ingestTechnicianTelemetry(user: AuthenticatedUser, input: TelemetryInput) {
  requireRole(user, ["TECHNICIAN"]);
  if (!user.technicianId) throw new ApiError(403, "FORBIDDEN", "This account has no technician profile");

  return telemetry.recordTelemetry(user.technicianId, input, (previous) => {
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

    const locationAccepted = errors.length === 0;
    if (input.batteryLevel < 0 || input.batteryLevel > 100) errors.push("battery_level_out_of_range");
    if (input.temperatureC < -40 || input.temperatureC > 85) errors.push("temperature_out_of_range");
    return { accepted: locationAccepted, errors };
  });
}
