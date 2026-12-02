export interface GPSRecord {
  timestamp: string;
  latitude: number;
  longitude: number;
  accuracyM?: number;
  accuracySource?: "original" | "simulated";
  sourceRecordId: string;
  trackId: string;
  /** Source data are recorded measurements; only their playback is simulated. */
  simulated: boolean;
  replayTimestamp?: string;
  sourceOrder?: number;
  simulation?: { batteryLevel?: number; temperatureC?: number; [key: string]: unknown };
}

export type SensorActivity = "STATIONARY" | "WALKING" | "UNCERTAIN" | "MISSING_DATA";
export interface AccelerometerRecord {
  timestampMs: number;
  /** No wall-clock timestamp exists in HAPT raw accelerometer files. */
  originalTimestamp?: null;
  replayTimestamp?: string;
  timeBasis: "derived_replay_relative_from_50Hz_sampling_rate";
  x: number;
  y: number;
  z: number;
  labelId?: number;
  label?: string;
  activityCategory?: SensorActivity;
  sourceRecordId: string;
  sourceSampleNumber: number;
  sourceSampleEnd?: number;
  simulated: boolean;
  simulatedSensorMissing?: boolean;
  simulation?: { batteryLevel?: number; temperatureC?: number; missingSensorInterval?: boolean; valuesAreSimulated?: true };
}

export interface PreparedDatasets {
  schemaVersion: number;
  sources: Record<string, Record<string, string | number | string[]>>;
  selections: Record<string, unknown>;
  accelerometer: AccelerometerRecord[];
  gps: GPSRecord[];
  gpsRoutes?: Record<string, GPSRecord[]>;
  simulatedGpsJump?: GPSRecord;
}
