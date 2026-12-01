import { describe, expect, it } from "vitest";
import type { AccelerometerRecord } from "../datasets/types";
import { accelerationMagnitude, applyActivityOverride, calculateWindowFeatures, classifyActivity, classifySlidingWindows } from "./activity";

function records(make: (index: number) => [number, number, number], missing = false): AccelerometerRecord[] {
  return Array.from({ length: 128 }, (_, index) => { const [x, y, z] = make(index); return { timestampMs: index * 20, timeBasis: "derived_replay_relative_from_50Hz_sampling_rate", x, y, z, sourceRecordId: `s${index}`, sourceSampleNumber: index + 1, simulated: false, simulatedSensorMissing: missing, simulation: { batteryLevel: 90, temperatureC: 25, missingSensorInterval: missing } }; });
}

describe("explainable acceleration activity", () => {
  it("calculates magnitude and window features", () => {
    expect(accelerationMagnitude({ x: 1, y: 2, z: 2 })).toBe(3);
    const features = calculateWindowFeatures(records(() => [0, 0, 1]));
    expect(features).toMatchObject({ meanMagnitude: 1, varianceMagnitude: 0, sampleCount: 128, range: 0 });
  });
  it("classifies stable and moving vectors, including gravity", () => {
    const stationary = records(() => [0.02, 0.01, 1]);
    const walking = records((i) => [0.3 * Math.sin(i * 0.7), 0.18 * Math.sin(i * 0.7 + 1), 1 + 0.2 * Math.sin(i * 0.7)]);
    expect(classifyActivity(stationary).automatic).toBe("STATIONARY");
    expect(classifyActivity(walking).automatic).toBe("WALKING");
  });
  it("handles missing intervals and manual override without replacing automatic state", () => {
    const missing = records(() => [0, 0, 1], true);
    expect(classifyActivity(missing).automatic).toBe("MISSING_DATA");
    expect(classifyActivity(records(() => [0, 0, 1]).map((sample, index) => ({ ...sample, simulatedSensorMissing: index === 60 }))).automatic).toBe("UNCERTAIN");
    expect(applyActivityOverride("MISSING_DATA", "WALKING")).toEqual({ automatic: "MISSING_DATA", selected: "MISSING_DATA", userOverride: false });
    expect(applyActivityOverride("STATIONARY", "WALKING")).toEqual({ automatic: "STATIONARY", selected: "WALKING", userOverride: true });
  });
  it("creates deterministic overlapping sliding windows", () => {
    const input = [...records(() => [0, 0, 1]), ...records((i) => [0.3 * Math.sin(i), 0, 1])];
    const windows = classifySlidingWindows(input);
    expect(windows.length).toBe(3);
    expect(windows[0]?.startIndex).toBe(0);
    expect(windows[1]?.startIndex).toBe(64);
  });
});
