import { describe, expect, it } from "vitest";
import { compareTransmissionCounts, decidePowerPolicy, planAdaptiveBatches, selectAdaptiveRecords } from "./power-policy";

describe("adaptive battery and transmission policy", () => {
  it("reduces sampling and increases batches at low battery", () => {
    const normal = decidePowerPolicy(80, 25, false);
    const low = decidePowerPolicy(10, 25, false);
    expect(low.samplingIntervalMs).toBeGreaterThan(normal.samplingIntervalMs);
    expect(low.recordsPerBatch).toBeGreaterThan(normal.recordsPerBatch);
  });
  it("limits workload when warm or critical and protects urgent freshness", () => {
    expect(decidePowerPolicy(80, 39, false).temperatureState).toBe("warm");
    expect(decidePowerPolicy(80, 45, false).temperatureState).toBe("critical");
    const urgent = decidePowerPolicy(5, 50, true);
    expect(urgent.samplingIntervalMs).toBe(1000);
    expect(urgent.recordsPerBatch).toBeLessThan(decidePowerPolicy(5, 50, false).recordsPerBatch);
  });
  it("runs a deterministic low-battery dataset through selection and batching", () => {
    const data = Array.from({ length: 400 }, (_, i) => ({ id: i, simulation: { batteryLevel: 24 - i * 0.03, temperatureC: 31 } }));
    const plan = planAdaptiveBatches(data, false);
    const metrics = compareTransmissionCounts(data.length, plan.records.length, 10);
    expect(plan.policyChanges.length).toBeGreaterThan(1);
    expect(plan.records.length).toBeLessThan(data.length);
    expect(plan.batches.length).toBeLessThan(data.length);
    expect(metrics.reductionPercentage).toBeGreaterThan(80);
  });
  it("keeps all records for an urgent mission while using shorter batches", () => {
    const data = Array.from({ length: 50 }, (_, i) => ({ id: i, simulation: { batteryLevel: 2, temperatureC: 45 } }));
    expect(selectAdaptiveRecords(data, true).records).toHaveLength(data.length);
    expect(planAdaptiveBatches(data, true).batches.length).toBe(10);
  });
});
