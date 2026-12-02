import type { GPSRecord } from "../datasets/types";

export interface GPSFilterConfig { maxPointAgeMs: number; maxAccuracyM: number; maxJumpM: number; maxSpeedMps: number }
export const defaultGPSFilterConfig: GPSFilterConfig = { maxPointAgeMs: 120_000, maxAccuracyM: 80, maxJumpM: 500, maxSpeedMps: 18 };
export interface GPSValidation {
  accepted: boolean;
  reasons: string[];
  distanceM?: number;
  timeDifferenceMs?: number;
  impliedSpeedMps?: number;
  latitude: number;
  longitude: number;
  timestamp: string;
  accuracyM?: number;
  sourceRecordId: string;
  source: string;
}

/** Convert a timezone-free source wall-clock value to a deterministic replay-axis number without labeling it UTC. */
export function timestampToReplayMs(value: string): number {
  if (/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) return Date.parse(value);
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?$/);
  if (!match) return Number.NaN;
  const [year, month, day, hour, minute, second] = match.slice(1, 7).map(Number);
  const millisecond = Number((match[7] ?? "").padEnd(3, "0") || 0);
  const replayMs = Date.UTC(year!, month! - 1, day!, hour!, minute!, second!, millisecond);
  const normalized = new Date(replayMs);
  return normalized.getUTCFullYear() === year && normalized.getUTCMonth() === month! - 1 && normalized.getUTCDate() === day && normalized.getUTCHours() === hour && normalized.getUTCMinutes() === minute && normalized.getUTCSeconds() === second ? replayMs : Number.NaN;
}

export function haversineMeters(a: Pick<GPSRecord, "latitude" | "longitude">, b: Pick<GPSRecord, "latitude" | "longitude">): number {
  const rad = (v: number) => v * Math.PI / 180;
  const dLat = rad(b.latitude - a.latitude); const dLon = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function validateGPSPoint(point: GPSRecord, previous: GPSRecord | undefined, replayNowMs: number, config = defaultGPSFilterConfig): GPSValidation {
  const reasons: string[] = [];
  const timestampMs = timestampToReplayMs(point.timestamp);
  if (!Number.isFinite(point.latitude) || point.latitude < -90 || point.latitude > 90 || !Number.isFinite(point.longitude) || point.longitude < -180 || point.longitude > 180) reasons.push("coordinates_out_of_range");
  if (!Number.isFinite(timestampMs)) reasons.push("invalid_timestamp");
  else if (replayNowMs - timestampMs > config.maxPointAgeMs) reasons.push("stale_point");
  else if (timestampMs - replayNowMs > 5_000) reasons.push("timestamp_in_future");
  if (point.accuracyM !== undefined && (!Number.isFinite(point.accuracyM) || point.accuracyM > config.maxAccuracyM || point.accuracyM < 0)) reasons.push("accuracy_exceeds_limit");

  let distanceM: number | undefined; let timeDifferenceMs: number | undefined; let impliedSpeedMps: number | undefined;
  if (previous && !reasons.includes("coordinates_out_of_range") && Number.isFinite(timestampMs)) {
    const previousMs = timestampToReplayMs(previous.timestamp);
    timeDifferenceMs = timestampMs - previousMs;
    if (timeDifferenceMs <= 0) reasons.push("non_increasing_timestamp");
    else {
      distanceM = haversineMeters(previous, point);
      impliedSpeedMps = distanceM / (timeDifferenceMs / 1000);
      if (distanceM > config.maxJumpM) reasons.push("geographic_jump_exceeds_limit");
      if (impliedSpeedMps > config.maxSpeedMps) reasons.push("implied_speed_exceeds_limit");
    }
  }
  return { accepted: reasons.length === 0, reasons, ...(distanceM !== undefined ? { distanceM, timeDifferenceMs, impliedSpeedMps } : {}), latitude: point.latitude, longitude: point.longitude, timestamp: point.timestamp, ...(point.accuracyM !== undefined ? { accuracyM: point.accuracyM } : {}), sourceRecordId: point.sourceRecordId, source: point.simulated ? "simulated-dataset" : "uci-gps-354" };
}

export function filterGPSSequence(points: GPSRecord[], config = defaultGPSFilterConfig, maxReferenceAgeMs = config.maxPointAgeMs) {
  if (!points.length) return { accepted: [] as GPSValidation[], rejected: [] as GPSValidation[] };
  const firstMs = timestampToReplayMs(points[0]!.timestamp);
  const accepted: GPSValidation[] = []; const rejected: GPSValidation[] = []; let lastAccepted: GPSRecord | undefined;
  for (const point of points) {
    const pointMs = timestampToReplayMs(point.timestamp);
    // Historical dataset dates remain in their own replay clock; only gaps inside the recording are stale.
    const reference = Number.isFinite(pointMs) ? pointMs + Math.min(maxReferenceAgeMs, 1_000) : firstMs;
    const result = validateGPSPoint(point, lastAccepted, reference, config);
    (result.accepted ? accepted : rejected).push(result);
    if (result.accepted) lastAccepted = point;
  }
  return { accepted, rejected };
}
