import { afterEach, describe, expect, it, vi } from "vitest";
import { ReplayEngine } from "./replay-engine";

afterEach(() => vi.useRealTimers());

describe("deterministic replay engine", () => {
  it("plays records in timestamp order and reports completion", async () => {
    vi.useFakeTimers();
    const received: number[] = [];
    const engine = new ReplayEngine([{ t: 0 }, { t: 20 }, { t: 40 }], { timestampMs: (record) => record.t, onRecord: (record) => { received.push(record.t); } });
    engine.start(); await vi.runAllTimersAsync();
    expect(received).toEqual([0, 20, 40]);
    expect(engine.snapshot()).toMatchObject({ status: "completed", index: 3, progress: 1 });
  });
  it("supports pause, resume, stop, reset, and speed limits", async () => {
    vi.useFakeTimers();
    const received: number[] = [];
    const engine = new ReplayEngine([{ t: 0 }, { t: 100 }, { t: 200 }], { timestampMs: (record) => record.t, onRecord: (record) => { received.push(record.t); } });
    engine.setSpeed(2); engine.start(); engine.pause(); await vi.runAllTimersAsync();
    expect(received).toEqual([0]);
    engine.resume(); await vi.runAllTimersAsync(); expect(received).toEqual([0, 100, 200]);
    engine.stop(); expect(engine.snapshot()).toMatchObject({ status: "stopped", index: 0 });
    engine.reset(); expect(engine.snapshot().status).toBe("idle");
    expect(() => engine.setSpeed(17)).toThrow(RangeError);
  });
  it("restores a persisted position inside a bounded chunk", async () => {
    vi.useFakeTimers(); const received: number[] = [];
    const engine = new ReplayEngine([{ t: 0 }, { t: 20 }, { t: 40 }], { timestampMs: (record) => record.t, onRecord: (record) => { received.push(record.t); } });
    engine.seek(1); engine.start(); await vi.runAllTimersAsync();
    expect(received).toEqual([20, 40]);
    expect(() => engine.seek(4)).toThrow(RangeError);
  });
});
