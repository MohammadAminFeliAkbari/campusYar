export interface GPSRecord {
  timestamp: string;
  latitude: number;
  longitude: number;
  accuracyM?: number;
  accuracySource?: "original" | "simulated";
  sourceRecordId: string;
  trackId: string;
  simulated: boolean;
  simulation?: Record<string, unknown>;
}

export type SensorActivity = "STATIONARY" | "WALKING" | "UNCERTAIN" | "MISSING_DATA";
export interface AccelerometerRecord {
  timestampMs: number;
  timeBasis: "derived_replay_relative_from_50Hz_sampling_rate";
  x: number;
  y: number;
  z: number;
  labelId?: number;
  label?: string;
  activityCategory?: SensorActivity;
  sourceRecordId: string;
  sourceSampleNumber: number;
  simulated: boolean;
  simulatedSensorMissing: boolean;
  simulation: { batteryLevel: number; temperatureC: number; missingSensorInterval: boolean };
}

export interface PreparedDatasets {
  schemaVersion: number;
  sources: Record<string, Record<string, string | number | string[]>>;
  selections: Record<string, unknown>;
  accelerometer: AccelerometerRecord[];
  gps: GPSRecord[];
  gpsRoutes?: Record<string, GPSRecord[]>;
  simulatedGpsJump: GPSRecord;
}
