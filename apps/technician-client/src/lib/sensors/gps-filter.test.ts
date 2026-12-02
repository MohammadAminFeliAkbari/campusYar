import { describe, expect, it } from "vitest";
import type { GPSRecord } from "../datasets/types";
import { defaultGPSFilterConfig, timestampToReplayMs, validateGPSPoint } from "./gps-filter";

const point = (timestamp: string, latitude: number, longitude: number, accuracyM = 10, id = "1"): GPSRecord => ({ timestamp, latitude, longitude, accuracyM, sourceRecordId: id, trackId: "30", simulated: false });
const at = "2014-11-04T18:38:15-03:00";

describe("GPS location validation", () => {
  it("normalizes source wall-clock timestamps to a deterministic replay axis without assigning a timezone", () => {
    expect(timestampToReplayMs("2014-09-13 07:24:32")).toBe(Date.UTC(2014, 8, 13, 7, 24, 32));
    expect(Number.isNaN(timestampToReplayMs("2014/09/13 07:24:32"))).toBe(true);
  });
  it("rejects out-of-range coordinates and malformed coordinates", () => {
    expect(validateGPSPoint(point(at, 91, 20), undefined, Date.parse(at)).reasons).toContain("coordinates_out_of_range");
    expect(validateGPSPoint(point(at, Number.NaN, 20), undefined, Date.parse(at)).reasons).toContain("coordinates_out_of_range");
  });
  it("rejects stale historical points only relative to the replay clock", () => {
    expect(validateGPSPoint(point(at, -10.93, -37.06), undefined, Date.parse(at) + 121_000).reasons).toContain("stale_point");
    expect(validateGPSPoint(point(at, -10.93, -37.06), undefined, Date.parse(at) + 1_000).reasons).not.toContain("stale_point");
    expect(validateGPSPoint(point(at, -10.93, -37.06), undefined, Date.now()).reasons).toContain("stale_point");
  });
  it("filters accuracy only when the source provides it", () => {
    expect(validateGPSPoint(point(at, 1, 1, 81), undefined, Date.parse(at)).reasons).toContain("accuracy_exceeds_limit");
    const missing = { ...point(at, 1, 1) }; delete missing.accuracyM;
    expect(validateGPSPoint(missing, undefined, Date.parse(at))).toMatchObject({ accepted: true, reasons: [] });
  });
  it("calculates distance, time, speed and rejects impossible jumps", () => {
    const previous = point(at, 0, 0, 5, "previous");
    const jump = point("2014-11-04T18:38:16-03:00", 0.02, 0.02, 5, "jump");
    const result = validateGPSPoint(jump, previous, Date.parse(jump.timestamp));
    expect(result.accepted).toBe(false);
    expect(result.distanceM).toBeGreaterThan(defaultGPSFilterConfig.maxJumpM);
    expect(result.timeDifferenceMs).toBe(1000);
    expect(result.impliedSpeedMps).toBeGreaterThan(defaultGPSFilterConfig.maxSpeedMps);
    expect(result.reasons).toEqual(expect.arrayContaining(["geographic_jump_exceeds_limit", "implied_speed_exceeds_limit"]));
  });
  it("never promotes a rejected point to the accepted previous location", () => {
    const first = point(at, 0, 0, 5, "first");
    const bad = point("2014-11-04T18:38:16-03:00", 1, 1, 5, "bad");
    const after = point("2014-11-04T18:38:20-03:00", 0.00001, 0.00001, 5, "after");
    const accepted = validateGPSPoint(first, undefined, Date.parse(at));
    const rejected = validateGPSPoint(bad, first, Date.parse(bad.timestamp));
    const acceptedAfter = validateGPSPoint(after, rejected.accepted ? bad : first, Date.parse(after.timestamp));
    expect(accepted.accepted).toBe(true); expect(rejected.accepted).toBe(false); expect(acceptedAfter.accepted).toBe(true);
  });
});
