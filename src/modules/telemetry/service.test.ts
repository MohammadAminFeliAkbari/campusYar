import { describe, expect, it, vi } from "vitest";
import type { AuthenticatedUser } from "@/modules/auth/authorization";
import { ingestTechnicianTelemetry } from "./service";

vi.mock("./repository", () => ({
  recordTelemetry: vi.fn(async (_id, _input, evaluate) => {
    const evaluation = evaluate({
      latitude: 35,
      longitude: 51,
      accuracyM: 10,
      recordedAt: new Date(Date.now() - 60_000),
    });
    return { locationAccepted: evaluation.accepted, validationErrors: evaluation.errors };
  }),
}));

const technician = { id: "user-1", role: "TECHNICIAN", technicianId: "tech-1" } as AuthenticatedUser;

describe("telemetry location validation", () => {
  it("stores a suspicious GPS jump as telemetry without accepting it as the latest location", async () => {
    const result = await ingestTechnicianTelemetry(technician, {
      latitude: 36,
      longitude: 52,
      accuracyM: 10,
      activityState: "AVAILABLE",
      batteryLevel: 80,
      temperatureC: 22,
      occurredAt: new Date().toISOString(),
    });
    expect(result.locationAccepted).toBe(false);
    expect(result.validationErrors).toContain("suspicious_gps_jump");
  });

  it("keeps valid GPS while recording an out-of-range battery sensor value", async () => {
    const result = await ingestTechnicianTelemetry(technician, {
      latitude: 35,
      longitude: 51,
      accuracyM: 10,
      activityState: "AVAILABLE",
      batteryLevel: 120,
      temperatureC: 22,
      occurredAt: new Date().toISOString(),
    });
    expect(result.locationAccepted).toBe(true);
    expect(result.validationErrors).toContain("battery_level_out_of_range");
  });

  it("stores nullable battery and temperature as missing instead of fabricating values", async () => {
    const result = await ingestTechnicianTelemetry(technician, {
      latitude: 35,
      longitude: 51,
      accuracyM: 10,
      activityState: "IDLE",
      batteryLevel: null,
      temperatureC: null,
      occurredAt: new Date().toISOString(),
    });
    expect(result.locationAccepted).toBe(true);
    expect(result.validationErrors).toEqual([]);
  });

  it("stores historical dataset locations but prevents them replacing live location", async () => {
    const result = await ingestTechnicianTelemetry(technician, {
      latitude: 35,
      longitude: 51,
      accuracyM: 10,
      activityState: "IDLE",
      batteryLevel: null,
      temperatureC: null,
      occurredAt: "2014-11-04T18:38:15-03:00",
    });
    expect(result.locationAccepted).toBe(false);
    expect(result.validationErrors).toContain("historical_timestamp_not_current_location");
  });
});
