import type { AccelerometerRecord, SensorActivity } from "../datasets/types";

export interface ActivityFeatures { meanMagnitude: number; varianceMagnitude: number; standardDeviation: number; range: number; meanAbsoluteChange: number; sampleCount: number; missingCount: number }
export interface ActivityThresholds { stationaryVarianceMax: number; walkingVarianceMin: number; walkingChangeMin: number; windowSize: number; stepSize: number }
export const defaultActivityThresholds: ActivityThresholds = { stationaryVarianceMax: 0.00035, walkingVarianceMin: 0.0008, walkingChangeMin: 0.008, windowSize: 128, stepSize: 64 };

export function accelerationMagnitude(sample: Pick<AccelerometerRecord, "x" | "y" | "z">) { return Math.sqrt(sample.x ** 2 + sample.y ** 2 + sample.z ** 2); }

export function calculateWindowFeatures(samples: AccelerometerRecord[]): ActivityFeatures | null {
  const usable = samples.filter((sample) => !sample.simulatedSensorMissing && [sample.x, sample.y, sample.z].every(Number.isFinite));
  if (!usable.length) return null;
  const magnitudes = usable.map(accelerationMagnitude);
  const meanMagnitude = magnitudes.reduce((sum, value) => sum + value, 0) / magnitudes.length;
  const varianceMagnitude = magnitudes.reduce((sum, value) => sum + (value - meanMagnitude) ** 2, 0) / magnitudes.length;
  const meanAbsoluteChange = magnitudes.slice(1).reduce((sum, value, index) => sum + Math.abs(value - magnitudes[index]!), 0) / Math.max(1, magnitudes.length - 1);
  return { meanMagnitude, varianceMagnitude, standardDeviation: Math.sqrt(varianceMagnitude), range: Math.max(...magnitudes) - Math.min(...magnitudes), meanAbsoluteChange, sampleCount: magnitudes.length, missingCount: samples.length - usable.length };
}

export function classifyActivity(samples: AccelerometerRecord[], thresholds = defaultActivityThresholds): { automatic: SensorActivity; features: ActivityFeatures | null; reason: string } {
  const features = calculateWindowFeatures(samples);
  if (!features) return { automatic: "MISSING_DATA", features: null, reason: "No sensor samples are available in this interval" };
  if (features.missingCount > 0) return { automatic: "UNCERTAIN", features, reason: "This window contains a partial sensor data gap" };
  if (features.sampleCount < Math.min(16, thresholds.windowSize)) return { automatic: "UNCERTAIN", features, reason: "Insufficient samples for a stable window" };
  if (features.varianceMagnitude <= thresholds.stationaryVarianceMax) return { automatic: "STATIONARY", features, reason: "Magnitude variance is below the stationary threshold" };
  if (features.varianceMagnitude >= thresholds.walkingVarianceMin && features.meanAbsoluteChange >= thresholds.walkingChangeMin) return { automatic: "WALKING", features, reason: "Variance and signal changes exceed walking thresholds" };
  return { automatic: "UNCERTAIN", features, reason: "Signal falls between stationary and walking thresholds" };
}

export function classifySlidingWindows(records: AccelerometerRecord[], thresholds = defaultActivityThresholds) {
  const windows: Array<{ startIndex: number; endIndex: number; automatic: SensorActivity; features: ActivityFeatures | null; reason: string }> = [];
  for (let startIndex = 0; startIndex < records.length; startIndex += thresholds.stepSize) {
    const window = records.slice(startIndex, startIndex + thresholds.windowSize);
    if (!window.length) break;
    const result = classifyActivity(window, thresholds);
    windows.push({ startIndex, endIndex: startIndex + window.length - 1, ...result });
    if (startIndex + thresholds.windowSize >= records.length) break;
  }
  return windows;
}

export interface ActivityDecision { automatic: SensorActivity; selected: SensorActivity; userOverride: boolean }
export function applyActivityOverride(automatic: SensorActivity, override?: Exclude<SensorActivity, "MISSING_DATA"> | null): ActivityDecision {
  return { automatic, selected: automatic === "MISSING_DATA" ? "MISSING_DATA" : override ?? automatic, userOverride: automatic !== "MISSING_DATA" && override != null };
}
