import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { normalizeMetadata, parseActivityNames, readAccelerometerText, readDatasetMetadata, readGpsCsv, readLabelFile, readLines } from "./readers";

function stream(text: string, chunks = 7) {
  const bytes = new TextEncoder().encode(text); let offset = 0;
  return new ReadableStream<Uint8Array>({ pull(controller) { if (offset >= bytes.length) { controller.close(); return; } controller.enqueue(bytes.slice(offset, offset + chunks)); offset += chunks; } });
}

describe("streaming dataset readers", () => {
  it("reads lines across chunk boundaries", async () => {
    const rows: string[] = []; for await (const line of readLines(stream("abc\r\ndef\nlast", 2))) rows.push(line);
    expect(rows).toEqual(["abc", "def", "last"]);
  });
  it("parses real GPS CSV fields and keeps record identifiers and source time", async () => {
    const rows = []; for await (const row of readGpsCsv(stream('"id","latitude","longitude","track_id","time"\n1,-10.9,-37.0,30,"2014-11-04 18:38:15"\n'))) rows.push(row);
    expect(rows[0]).toMatchObject({ latitude: -10.9, longitude: -37, trackId: "30", sourceRecordId: "1", timestamp: "2014-11-04 18:38:15", simulated: false });
    expect(rows[0]?.accuracyM).toBeUndefined();
  });
  it("parses HAPT axes, derived 50Hz relative timestamps, activity labels and IDs", async () => {
    const rows = []; for await (const row of readAccelerometerText(stream("0.1 0.2 0.9\n0.2 0.3 1.0\n"), 1, 1)) rows.push(row);
    expect(rows.map((r) => [r.x, r.y, r.z])).toEqual([[0.1, 0.2, 0.9], [0.2, 0.3, 1]]);
    expect(rows[1]).toMatchObject({ timestampMs: 20, originalTimestamp: null, sourceRecordId: "acc_exp01_user01:2", timeBasis: "derived_replay_relative_from_50Hz_sampling_rate" });
    expect([...parseActivityNames("1 WALKING\n2 WALKING_UPSTAIRS")]).toEqual([[1, "WALKING"], [2, "WALKING_UPSTAIRS"]]);
  });
  it("reads original five-column HAPT activity ranges and validates metadata", async () => {
    const labels = []; for await (const row of readLabelFile(stream("1 1 5 250 1232\n"))) labels.push(row);
    expect(labels[0]).toEqual({ experiment: 1, user: 1, activityId: 5, startSample: 250, endSample: 1232 });
    expect(normalizeMetadata({ dataset: "UCI HAPT", samplingHz: 50 }).samplingHz).toBe(50);
    await expect(readDatasetMetadata(stream('{"dataset":"GPS #354","timezone":"GMT-3"}'))).resolves.toMatchObject({ dataset: "GPS #354", timezone: "GMT-3" });
    expect(() => normalizeMetadata({ dataset: "" })).toThrow();
  });
  it("loads deterministic prepared samples from the real source files", async () => {
    const data = JSON.parse(await readFile("apps/technician-client/public/data/prepared-datasets.json", "utf8"));
    expect(data.accelerometer).toHaveLength(500);
    expect(data.accelerometer[0]).toMatchObject({ sourceRecordId: "acc_exp01_user01:250", label: "STANDING", simulated: false });
    expect(data.accelerometer.every((row: { simulatedSensorMissing: boolean }) => row.simulatedSensorMissing === false)).toBe(true);
    expect(data.gps).toHaveLength(646);
    expect(data.gps[0]).toMatchObject({ trackId: "30", simulated: false });
    expect(data.gps[0]).not.toHaveProperty("accuracyM");
    expect(data).not.toHaveProperty("simulatedGpsJump");
    expect(data.gpsRoutes["41"].length).toBeGreaterThan(0);
  });
});
