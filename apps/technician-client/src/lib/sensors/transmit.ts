import type { GPSRecord } from "../datasets/types";
import { validateGPSPoint } from "./gps-filter";
import type { PolicyDecision } from "./power-policy";

export interface TelemetryEvent { source: string; eventType: string; occurredAt: string; latitude: number; longitude: number; accuracyM: number | null; activityState: "STATIONARY" | "WALKING" | "UNCERTAIN" | "MISSING_DATA" | "IDLE"; batteryLevel: number | null; temperatureC: number | null; payload: Record<string, unknown> }
export function gpsToTelemetry(point: GPSRecord, state: TelemetryEvent["activityState"], batteryLevel: number | null, temperatureC: number | null, validation: ReturnType<typeof validateGPSPoint>): TelemetryEvent {
  return { source: "dataset-replay", eventType: "sensor.dataset-replay", occurredAt: new Date().toISOString(), latitude: point.latitude, longitude: point.longitude, accuracyM: point.accuracyM ?? null, activityState: state, batteryLevel, temperatureC, payload: { isSimulated: true, replayTimestamp: new Date().toISOString(), originalTimestamp: point.timestamp, source: "UCI_GPS_354", sourceRecordId: point.sourceRecordId, trackId: point.trackId, accuracySource: point.accuracyM === undefined ? "unavailable_in_source" : point.accuracySource ?? "original", localValidation: validation } };
}

export async function postTelemetry(baseUrl: string, token: string, event: TelemetryEvent, idempotencyKey = crypto.randomUUID(), requestId = crypto.randomUUID()) {
  const response = await fetch(`${baseUrl}/telemetry`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, "Idempotency-Key": idempotencyKey, "X-Request-ID": requestId }, body: JSON.stringify(event) });
  const body: unknown = await response.json();
  if (!response.ok) throw new Error(`Telemetry API returned ${response.status}: ${JSON.stringify(body)}`);
  return body;
}

export async function postTelemetryBatch(baseUrl: string, token: string, events: TelemetryEvent[], idempotencyKey = crypto.randomUUID(), requestId = crypto.randomUUID()) {
  const response = await fetch(`${baseUrl}/telemetry/batch`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, "Idempotency-Key": idempotencyKey, "X-Request-ID": requestId }, body: JSON.stringify({ events }) });
  const body: unknown = await response.json();
  if (!response.ok) throw new Error(`Telemetry batch API returned ${response.status}: ${JSON.stringify(body)}`);
  return body;
}

export function policyForGPSRecord(record: GPSRecord, urgent: boolean, decide: (battery: number, temperature: number, urgent: boolean) => PolicyDecision) {
  return decide(Number(record.simulation?.batteryLevel ?? 100), Number(record.simulation?.temperatureC ?? 25), urgent);
}
