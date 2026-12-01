import "server-only";

import { ApiError } from "@/lib/server/api";
import type { AuthenticatedUser } from "@/modules/auth/authorization";
import { requireRole } from "@/modules/auth/authorization";
import * as assignment from "./repository";
import { invalidateCache } from "@/modules/cache/service";

const MAX_ACTIVE_JOBS = 3;
const URGENT_LOCATION_MAX_AGE_MS = Number(process.env.URGENT_LOCATION_MAX_AGE_MS ?? 5 * 60_000);
const STANDARD_LOCATION_MAX_AGE_MS = Number(process.env.LOCATION_MAX_AGE_MS ?? 30 * 60_000);
const URGENT_LOCATION_MAX_ACCURACY_M = Number(process.env.URGENT_LOCATION_MAX_ACCURACY_M ?? 50);
const STANDARD_LOCATION_MAX_ACCURACY_M = Number(process.env.LOCATION_MAX_ACCURACY_M ?? 100);
export function distanceMeters(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const earthRadiusMeters = 6_371_000;
  const latitudeDelta = radians(b.latitude - a.latitude);
  const longitudeDelta = radians(b.longitude - a.longitude);
  const haversine = Math.min(1, Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(longitudeDelta / 2) ** 2);
  return 2 * earthRadiusMeters * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

export async function assignNearestEligibleTechnician(user: AuthenticatedUser, requestId: string) {
  requireRole(user, ["SUPERVISOR"]);

  return assignment.withAssignmentTransaction(async (tx) => {
    const request = await assignment.getRequestForAssignment(tx, requestId);
    if (!request) throw new ApiError(404, "REQUEST_NOT_FOUND", "Maintenance request was not found");
    if (request.status !== "OPEN" && request.status !== "ASSIGNED") {
      throw new ApiError(409, "REQUEST_NOT_ASSIGNABLE", "Only open or assigned requests can be assigned or reassigned");
    }
    if (request.latitude === null || request.longitude === null) {
      throw new ApiError(422, "REQUEST_LOCATION_REQUIRED", "The request must include a location before assignment");
    }

    const requiredSkillIds = request.requiredSkills.map(({ skillId }) => skillId);
    const now = new Date();
    const maxAgeMs = request.priority === "URGENT" ? URGENT_LOCATION_MAX_AGE_MS : STANDARD_LOCATION_MAX_AGE_MS;
    const maxAccuracyM = request.priority === "URGENT" ? URGENT_LOCATION_MAX_ACCURACY_M : STANDARD_LOCATION_MAX_ACCURACY_M;
    const target = { latitude: Number(request.latitude), longitude: Number(request.longitude) };
    const initialTechnicians = await assignment.findAvailableTechnicians(tx);
    await assignment.lockTechnicians(tx, initialTechnicians.map(({ id }) => id));
    const technicians = await assignment.findAvailableTechnicians(tx);
    const evaluated = technicians.map((technician) => {
      const skillIds = new Set(technician.skills.map(({ skillId }) => skillId));
      const location = technician.location;
      const skillsMatch = requiredSkillIds.every((skillId) => skillIds.has(skillId));
      if (!skillsMatch || !location || ["OFFLINE", "MISSING_DATA"].includes(location.activityState)) return { technician, eligible: false, skillsMatch };
      const age = now.getTime() - location.recordedAt.getTime();
      if (age < 0 || age > maxAgeMs || location.accuracyM > maxAccuracyM) return { technician, eligible: false, skillsMatch };
      const valid = Number.isFinite(Number(location.latitude)) && Number.isFinite(Number(location.longitude));
      return { technician, eligible: valid, skillsMatch };
    });
    const eligible = evaluated.filter(({ eligible: isEligible }) => isEligible).map(({ technician }) => technician);

    const openJobCounts = await assignment.countOpenJobs(tx, eligible.map(({ id }) => id), requestId);
    const available = eligible
      .filter(({ id }) => id !== request.technicianId)
      .filter(({ id }) => (openJobCounts.get(id) ?? 0) < MAX_ACTIVE_JOBS)
      .map((technician) => ({
        technician,
        distance: distanceMeters(target, {
          latitude: Number(technician.location!.latitude),
          longitude: Number(technician.location!.longitude),
        }),
      }))
      .sort((a, b) => a.distance - b.distance || a.technician.id.localeCompare(b.technician.id));

    const selected = available[0]?.technician;
    if (!selected) throw new ApiError(409, "NO_ELIGIBLE_TECHNICIAN", "No eligible technician has capacity and a valid location");

    const changed = await assignment.assignIfOpen(tx, requestId, request.version, selected.id, user.id);
    if (changed.count === 0) throw new ApiError(409, "REQUEST_ALREADY_ASSIGNED", "The request was assigned concurrently");
    const result = await assignment.getAssignedRequest(tx, requestId);
    invalidateCache("request-list:");
    invalidateCache("statistics:");
    return {
      request: result,
      assignment: {
        technicianId: selected.id,
        distanceMeters: available[0]!.distance,
        skillMatch: true,
        activeAssignmentCount: openJobCounts.get(selected.id) ?? 0,
        locationRecordedAt: selected.location!.recordedAt.toISOString(),
        gpsAccuracyM: selected.location!.accuracyM,
        locationFreshnessMs: now.getTime() - selected.location!.recordedAt.getTime(),
        decision: "ASSIGNED_NEAREST_ELIGIBLE",
        explanation: `Selected ${selected.id}: all ${requiredSkillIds.length} required skills match, with ${openJobCounts.get(selected.id) ?? 0} active assignments and a fresh location (${selected.location!.accuracyM}m accuracy).`,
      },
    };
  });
}
