import { createReadStream, promises as fs } from "node:fs";
import { createInterface } from "node:readline";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const gpsDir = path.join(root, "moreData/clientData/gps+trajectories/GPS Trajectory");
const haptDir = path.join(root, "moreData/clientData/smartphone+based+recognition+of+human+activities+and+postural+transitions");
const outDir = path.join(root, "apps/technician-client/public/data");
const activityNames = Object.fromEntries((await fs.readFile(path.join(haptDir, "activity_labels.txt"), "utf8"))
  .trim().split(/\r?\n/).map((line) => { const [, id, name] = line.trim().match(/^(\d+)\s+(\S+)/); return [Number(id), name]; }));
const activityCategory = (id) => [1, 2, 3].includes(id) ? "WALKING" : [4, 5, 6].includes(id) ? "STATIONARY" : "UNCERTAIN";

const labels = (await fs.readFile(path.join(haptDir, "RawData/labels.txt"), "utf8"))
  .trim().split(/\r?\n/).map((line) => line.trim().split(/\s+/).map(Number));
const chosen = { experiment: 1, user: 1, file: "RawData/acc_exp01_user01.txt", firstSample: 250, sampleCount: 500 };
const wantedLabel = labels.find(([experiment, user, activity, start, end]) => experiment === chosen.experiment && user === chosen.user && activity === 5 && start <= chosen.firstSample && end >= chosen.firstSample + chosen.sampleCount - 1);
if (!wantedLabel) throw new Error("Chosen sample range has no complete original label segment");

async function* lines(file) {
  const reader = createInterface({ input: createReadStream(file), crlfDelay: Infinity });
  for await (const line of reader) yield line;
}

const accelerometer = [];
let lineNumber = 0;
for await (const line of lines(path.join(haptDir, chosen.file))) {
  lineNumber++;
  if (lineNumber < chosen.firstSample) continue;
  if (lineNumber >= chosen.firstSample + chosen.sampleCount) break;
  const [x, y, z] = line.trim().split(/\s+/).map(Number);
  if (![x, y, z].every(Number.isFinite)) throw new Error(`Invalid accelerometer row ${lineNumber}`);
  const offset = lineNumber - chosen.firstSample;
  accelerometer.push({
    timestampMs: offset * 20,
    timeBasis: "derived_replay_relative_from_50Hz_sampling_rate",
    x, y, z,
    labelId: wantedLabel[2],
    label: activityNames[wantedLabel[2]],
    activityCategory: activityCategory(wantedLabel[2]),
    sourceRecordId: `acc_exp${String(chosen.experiment).padStart(2, "0")}_user${String(chosen.user).padStart(2, "0")}:${lineNumber}`,
    sourceSampleNumber: lineNumber,
    simulated: false,
    simulatedSensorMissing: offset >= 200 && offset < 205,
    simulation: {
      batteryLevel: Number((22 - offset * 0.008).toFixed(1)),
      temperatureC: Number((31 + Math.sin(offset / 45) * 0.7).toFixed(1)),
      missingSensorInterval: offset >= 200 && offset < 205,
    },
  });
}
if (accelerometer.length !== chosen.sampleCount) throw new Error(`Expected ${chosen.sampleCount} accelerometer rows, read ${accelerometer.length}`);

const gpsRowsByTrack = new Map([["30", []], ["41", []]]);
let gpsHeader;
for await (const line of lines(path.join(gpsDir, "go_track_trackspoints.csv"))) {
  if (!gpsHeader) { gpsHeader = line.split(",").map((value) => value.replaceAll('"', "")); continue; }
  const cells = line.split(",").map((value) => value.replaceAll('"', ""));
  const row = Object.fromEntries(gpsHeader.map((key, index) => [key, cells[index]]));
  if (gpsRowsByTrack.has(row.track_id)) gpsRowsByTrack.get(row.track_id).push(row);
}
const gpsRows = gpsRowsByTrack.get("30");
if (gpsRows.length < 2) throw new Error("Selected real GPS route has insufficient points");
const gps = gpsRows.map((row, index) => ({
  timestamp: `${row.time.replace(" ", "T")}-03:00`,
  latitude: Number(row.latitude),
  longitude: Number(row.longitude),
  accuracyM: 12 + (index % 8) * 3,
  accuracySource: "simulated",
  sourceRecordId: row.id,
  trackId: row.track_id,
  simulated: false,
  simulation: {
    batteryLevel: Number((24 - (index / gpsRows.length) * 8).toFixed(1)),
    temperatureC: Number((32 + Math.sin(index / 30)).toFixed(1)),
    batteryAndTemperatureSource: "simulated",
  },
}));
const gpsRoutes = { "30": gps, "41": gpsRowsByTrack.get("41").map((row, index) => ({
  timestamp: `${row.time.replace(" ", "T")}-03:00`, latitude: Number(row.latitude), longitude: Number(row.longitude), accuracyM: 12 + (index % 8) * 3, accuracySource: "simulated", sourceRecordId: row.id, trackId: row.track_id, simulated: false,
  simulation: { batteryLevel: Number((24 - (index / gpsRowsByTrack.get("41").length) * 8).toFixed(1)), temperatureC: Number((32 + Math.sin(index / 30)).toFixed(1)), batteryAndTemperatureSource: "simulated" },
})) };
const sourceJump = gps[80];
const jump = {
  ...sourceJump,
  timestamp: new Date(new Date(sourceJump.timestamp).getTime() + 1_000).toISOString(),
  latitude: Number((sourceJump.latitude + 0.025).toFixed(7)),
  longitude: Number((sourceJump.longitude + 0.025).toFixed(7)),
  sourceRecordId: `simulated-jump-after-${sourceJump.sourceRecordId}`,
  simulated: true,
  simulation: { ...sourceJump.simulation, kind: "artificial_gps_jump", timestampSource: "derived_from_source_timestamp_plus_1s" },
};

const prepared = {
  schemaVersion: 1,
  generatedAt: "deterministic",
  sources: {
    gps: { dataset: "UCI GPS Trajectories #354", file: "go_track_trackspoints.csv", metadataFile: "go_track_tracks.csv", license: "CC BY 4.0", sourceTimezone: "GMT-3", accuracyM: "simulated; source file has no accuracy column" },
    accelerometer: { dataset: "UCI Smartphone-Based Recognition of Human Activities and Postural Transitions #341", file: chosen.file, labelsFile: "RawData/labels.txt", samplingHz: 50, axes: ["x", "y", "z"], units: "g", timestamp: "not present in raw sample file; replay-relative offsets derived at 50 Hz", license: "CC BY 4.0" },
  },
  selections: {
    accelerometer: { experiment: chosen.experiment, user: chosen.user, firstSourceSample: chosen.firstSample, lastSourceSample: chosen.firstSample + chosen.sampleCount - 1, labelId: wantedLabel[2], label: activityNames[wantedLabel[2]], activityCategory: activityCategory(wantedLabel[2]), continuousSamples: chosen.sampleCount },
    gps: { trackId: "30", sourceRecordIds: [gps[0].sourceRecordId, gps.at(-1).sourceRecordId], records: gps.length, originalTimestampsRetained: true },
  },
  accelerometer,
  gps,
  gpsRoutes,
  simulatedGpsJump: jump,
};
await fs.mkdir(outDir, { recursive: true });
await fs.writeFile(path.join(outDir, "prepared-datasets.json"), `${JSON.stringify(prepared)}\n`);

console.log(`Prepared ${accelerometer.length} HAPT samples (${accelerometer[0].sourceRecordId} … ${accelerometer.at(-1).sourceRecordId}) and ${gps.length} actual GPS records from track 30.`);
