import { afterEach, describe, expect, it, vi } from "vitest";
import { compareTransmissionCounts, planAdaptiveBatches } from "./power-policy";
import { postTelemetry, postTelemetryBatch, type TelemetryEvent } from "./transmit";

afterEach(() => vi.unstubAllGlobals());

const event: TelemetryEvent = { source: "test", eventType: "gps.location", occurredAt: "2014-11-04T18:38:15-03:00", latitude: -10.9, longitude: -37, accuracyM: 15, activityState: "IDLE", batteryLevel: 10, temperatureC: 25, payload: { sourceRecordId: "1" } };

describe("fixed and adaptive HTTP transmission", () => {
  it("counts real request invocations for fixed single records and adaptive batches", async () => {
    const calls: Array<[RequestInfo | URL, RequestInit | undefined]> = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => { calls.push([input, init]); return Response.json({ accepted: true }); });
    vi.stubGlobal("fetch", fetchMock);
    for (let i = 0; i < 3; i++) await postTelemetry("http://localhost:3000/api", "secret-token", event);
    await postTelemetryBatch("http://localhost:3000/api", "secret-token", [event, event, event]);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(calls[0]?.[0]).toBe("http://localhost:3000/api/telemetry");
    expect(calls[3]?.[0]).toBe("http://localhost:3000/api/telemetry/batch");
    expect(calls[3]?.[1]).toMatchObject({ headers: { Authorization: "Bearer secret-token" } });
    expect(compareTransmissionCounts(3, 3, 3).reductionPercentage).toBeCloseTo(66.67, 1);
  });
  it("creates adaptive batches from the same deterministic low-battery data", () => {
    const source = Array.from({ length: 120 }, (_, index) => ({ index, simulation: { batteryLevel: 24 - index * 0.08, temperatureC: 29 } }));
    const plan = planAdaptiveBatches(source, false);
    expect(plan.records.every((record) => source.includes(record))).toBe(true);
    expect(plan.batches.flat()).toEqual(plan.records);
    expect(plan.batches.length).toBeLessThan(plan.records.length);
  });
});
