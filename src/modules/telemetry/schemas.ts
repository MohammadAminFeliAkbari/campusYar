import { z } from "zod";

export const telemetrySchema = z.object({
  latitude: z.number().finite(),
  longitude: z.number().finite(),
  accuracyM: z.number().finite(),
  activityState: z.enum(["STATIONARY", "WALKING", "UNCERTAIN", "IDLE", "MISSING_DATA", "AVAILABLE", "ON_TASK", "OFFLINE"]),
  batteryLevel: z.number().finite(),
  temperatureC: z.number().finite(),
  occurredAt: z.iso.datetime(),
}).strict();

export type TelemetryInput = z.infer<typeof telemetrySchema>;
