import { afterEach, describe, expect, it, vi } from "vitest";
import { getDataset, listDatasets, parseChunkQuery, readDatasetChunk } from "./server";

const root = new URL("../../../../../moreData/clientData", import.meta.url).pathname;
const previous = process.env.DATASET_ROOT;
afterEach(() => { if (previous === undefined) delete process.env.DATASET_ROOT; else process.env.DATASET_ROOT = previous; vi.restoreAllMocks(); });

describe("restricted research dataset reader", () => {
  it("discovers GPS tracks and HAPT accelerometer recordings from the source directories", async () => {
    process.env.DATASET_ROOT = root;
    const datasets = await listDatasets();
    expect(datasets.find((dataset) => dataset.id === "gps-track-30" && dataset.kind === "gps")).toMatchObject({ samples: 646, availableFields: ["id", "latitude", "longitude", "track_id", "time"] });
    expect(datasets.some((dataset) => dataset.id === "hapt-acc-exp01-user01" && dataset.samplingHz === 50 && dataset.units === "g")).toBe(true);
  });

  it("rejects path traversal and unknown IDs without touching arbitrary files", async () => {
    process.env.DATASET_ROOT = root;
    await expect(getDataset("../../etc/passwd")).rejects.toThrow("Unknown dataset");
    await expect(getDataset("gps-track-999999")).rejects.toThrow("Unknown dataset");
  });

  it("returns bounded GPS and labeled accelerometer chunks from the original files", async () => {
    process.env.DATASET_ROOT = root;
    const gps = await readDatasetChunk("gps-track-30", 0, 3);
    expect(gps.rows).toHaveLength(3);
    expect(gps.rows[0]).toMatchObject({ latitude: expect.any(Number), longitude: expect.any(Number), trackId: "30", accuracyM: null, timestamp: expect.stringMatching(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/) });
    expect(gps.nextOffset).toBe(3);
    const hapt = await readDatasetChunk("hapt-acc-exp01-user01", 249, 4);
    expect(hapt.rows).toHaveLength(4);
    expect(hapt.rows[0]).toMatchObject({ sample: 250, sampleIndex: 250, timestampMs: 4980, originalTimestamp: null, units: "g", x: expect.any(Number), y: expect.any(Number), z: expect.any(Number), labelId: 5 });
  });

  it("validates offset and limit bounds and reports a missing root", async () => {
    expect(parseChunkQuery(new URL("http://local/?offset=4&limit=10"))).toEqual({ offset: 4, limit: 10 });
    expect(() => parseChunkQuery(new URL("http://local/?offset=-1&limit=501"))).toThrow();
    process.env.DATASET_ROOT = "/tmp/campusyar-no-dataset-root";
    await expect(listDatasets()).rejects.toThrow("Dataset source directory is not configured or is missing.");
  });
});
