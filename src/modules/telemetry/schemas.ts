import { z } from "zod";

export const telemetrySchema = z.object({
  source: z.string().trim().min(1).max(80).optional(),
  eventType: z.string().trim().min(1).max(100).optional(),
  payload: z.record(z.string(), z.unknown()).optional().refine((value) => !value || (Object.keys(value).length <= 100 && JSON.stringify(value).length <= 64_000), "Payload must be at most 64 KB and 100 keys"),
  latitude: z.number().finite(),
  longitude: z.number().finite(),
  accuracyM: z.number().finite(),
  activityState: z.enum(["STATIONARY", "WALKING", "UNCERTAIN", "IDLE", "MISSING_DATA", "AVAILABLE", "ON_TASK", "OFFLINE"]),
  batteryLevel: z.number().finite().nullable().optional(),
  temperatureC: z.number().finite().nullable().optional(),
  occurredAt: z.iso.datetime(),
  maintenanceRequestId: z.string().min(1).optional(),
}).strict();

export type TelemetryInput = z.infer<typeof telemetrySchema>;
export const telemetryBatchSchema = z.object({ events: z.array(telemetrySchema).min(1).max(100) }).strict();
