import "server-only";
import { createReadStream } from "node:fs";
import { readdir, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";

const GPS_DIR = "gps+trajectories/GPS Trajectory";
const HAPT_DIR = "smartphone+based+recognition+of+human+activities+and+postural+transitions";
const GPS_FILE = "go_track_trackspoints.csv";
const MAX_LIMIT = 500;
export type DatasetInfo = { id: string; kind: "gps" | "accelerometer"; title: string; samples?: number; samplingHz?: number; units?: string; timestampBasis: string; labelsAvailable?: boolean; availableFiles?: string[]; availableFields?: string[]; labels?: string[]; source: string };
const catalogCache = new Map<string, { at: number; datasets: DatasetInfo[] }>();

function configuredRoot() {
  return path.resolve(process.env.DATASET_ROOT ?? path.resolve(process.cwd(), "../../moreData/clientData"));
}
async function safeFile(relative: string): Promise<string> {
  const root = await realpath(configuredRoot());
  const candidate = await realpath(path.join(root, relative));
  if (candidate !== root && !candidate.startsWith(root + path.sep)) throw new Error("Dataset file is outside the configured dataset root");
  if (!(await stat(candidate)).isFile()) throw new Error("Dataset source is unavailable");
  return candidate;
}
function unavailable(error: unknown) {
  if (error instanceof Error && ("code" in error) && (error as NodeJS.ErrnoException).code === "ENOENT") return new Error("Dataset source directory is not configured or is missing.");
  return error;
}
function validateId(id: string) {
  if (!/^(gps-track-\d+|hapt-acc-exp\d{2}-user\d{2})$/.test(id)) throw new Error("Unknown dataset");
}

export async function listDatasets(): Promise<DatasetInfo[]> {
  const cacheKey = configuredRoot(); const cached = catalogCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 60_000) return cached.datasets;
  const datasets = await discoverDatasets();
  catalogCache.set(cacheKey, { at: Date.now(), datasets });
  return datasets;
}

async function discoverDatasets(): Promise<DatasetInfo[]> {
  try {
    const gpsFile = await safeFile(path.join(GPS_DIR, GPS_FILE));
    const haptRoot = await safeFile(path.join(HAPT_DIR, "README.txt"));
    const root = path.dirname(haptRoot);
    const haptNames = await readdir(path.join(root, "RawData"));
    const tracks = new Map<string, number>(); let first = true;
    const lines = createInterface({ input: createReadStream(gpsFile), crlfDelay: Infinity });
    for await (const line of lines) {
      if (first) { first = false; continue; }
      const cells = parseCsv(line); const track = cells[3];
      if (/^\d+$/.test(track ?? "")) tracks.set(track!, (tracks.get(track!) ?? 0) + 1);
    }
    return [
      ...[...tracks].sort(([a], [b]) => Number(a) - Number(b)).map(([track, samples]) => ({ id: `gps-track-${track}`, kind: "gps" as const, title: `GPS trajectory ${track}`, samples, timestampBasis: "Source local date and time; timezone not specified in CSV", availableFiles: [GPS_FILE, "go_track_tracks.csv"], availableFields: ["id", "latitude", "longitude", "track_id", "time"], source: "UCI GPS Trajectories · original CSV" })),
      ...await Promise.all(haptNames.filter((name) => /^acc_exp\d{2}_user\d{2}\.txt$/.test(name)).sort().map(async (name) => {
        const [, exp, user] = name.match(/^acc_exp(\d{2})_user(\d{2})\.txt$/)!;
        const source = await safeFile(path.join(HAPT_DIR, "RawData", name));
        let samples = 0;
        const sourceLines = createInterface({ input: createReadStream(source), crlfDelay: Infinity });
        for await (const line of sourceLines) if (line.trim()) samples++;
        return { id: `hapt-acc-exp${exp}-user${user}`, kind: "accelerometer" as const, title: `HAPT experiment ${exp}, user ${user}`, samples, samplingHz: 50, units: "g", timestampBasis: "Relative sample offset derived from documented 50 Hz rate; no wall-clock timestamp in raw file", labelsAvailable: true, availableFiles: [`RawData/${name}`, "RawData/labels.txt", "activity_labels.txt"], availableFields: ["x", "y", "z", "sampleIndex", "activityLabel"], labels: ["WALKING", "WALKING_UPSTAIRS", "WALKING_DOWNSTAIRS", "SITTING", "STANDING", "LAYING", "STAND_TO_SIT", "SIT_TO_STAND", "SIT_TO_LIE", "LIE_TO_SIT", "STAND_TO_LIE", "LIE_TO_STAND"], source: "UCI HAPT · original raw accelerometer samples" };
      })),
    ];
  } catch (error) { throw unavailable(error); }
}

export async function getDataset(id: string) {
  validateId(id); const all = await listDatasets(); const found = all.find((item) => item.id === id);
  if (!found) throw new Error("Unknown dataset");
  return found;
}

export async function readDatasetChunk(id: string, offset: number, requestedLimit: number) {
  const info = await getDataset(id); const limit = Math.min(requestedLimit, MAX_LIMIT); const rows: unknown[] = [];
  if (info.kind === "gps") {
    const file = await safeFile(path.join(GPS_DIR, GPS_FILE)); let header: string[] | undefined; const points: Array<Record<string, unknown> & { sourceOrder: number; timestamp: string }> = []; const rejected: Array<{ sourceOrder: number; id: string | null; reason: string }> = []; let index = 0;
    const lines = createInterface({ input: createReadStream(file), crlfDelay: Infinity });
    for await (const line of lines) {
      if (!header) { header = parseCsv(line); continue; }
      if (!line.trim()) continue;
      const cells = parseCsv(line); const row = Object.fromEntries(header.map((key, i) => [key, cells[i] ?? ""]));
      if (row.track_id !== id.slice("gps-track-".length)) continue;
      {
        const latitude = Number(row.latitude); const longitude = Number(row.longitude);
        const reasons: string[] = [];
        if (!row.latitude.trim() || !row.longitude.trim() || !Number.isFinite(latitude) || latitude < -90 || latitude > 90) reasons.push("invalid_latitude");
        if (!row.longitude.trim() || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) reasons.push("invalid_longitude");
        if (!row.time.trim() || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(row.time) || Number.isNaN(Date.parse(`${row.time.replace(" ", "T")}Z`))) reasons.push("invalid_timestamp");
        if (reasons.length) rejected.push({ sourceOrder: index, id: row.id || null, reason: reasons.join(",") });
        else points.push({ id: row.id, latitude, longitude, accuracyM: null, trackId: row.track_id, timestamp: row.time, sourceOrder: index });
      }
      index++;
    }
    // CSV files are mostly ordered by track but timestamps are the authoritative replay order.
    points.sort((a, b) => a.timestamp.localeCompare(b.timestamp) || a.sourceOrder - b.sourceOrder);
    rows.push(...points.slice(offset, offset + limit));
    return { dataset: info, offset, limit, rows, rejectedCount: rejected.length, rejected: rejected.slice(offset, offset + limit), nextOffset: offset + rows.length < points.length ? offset + rows.length : null, totalValid: points.length };
  }
  const [, exp, user] = id.match(/^hapt-acc-exp(\d{2})-user(\d{2})$/)!;
  const relative = path.join(HAPT_DIR, "RawData", `acc_exp${exp}_user${user}.txt`);
  const labelFile = await safeFile(path.join(HAPT_DIR, "RawData", "labels.txt"));
  const activityFile = await safeFile(path.join(HAPT_DIR, "activity_labels.txt"));
  const segmentLines = createInterface({ input: createReadStream(labelFile), crlfDelay: Infinity }); const segments: Array<{ activityId: number; from: number; to: number }> = [];
  for await (const line of segmentLines) { const values = line.trim().split(/\s+/).map(Number); if (values.length === 5 && values[0] === Number(exp) && values[1] === Number(user)) segments.push({ activityId: values[2]!, from: values[3]!, to: values[4]! }); }
  const nameLines = createInterface({ input: createReadStream(activityFile), crlfDelay: Infinity }); const activityNames = new Map<number, string>();
  for await (const line of nameLines) { const match = line.trim().match(/^(\d+)\s+(\S+)/); if (match) activityNames.set(Number(match[1]), match[2]!); }
  const file = await safeFile(relative); const lines = createInterface({ input: createReadStream(file), crlfDelay: Infinity }); let index = 0; const rejected: Array<{ sample: number; reason: string }> = [];
  for await (const line of lines) {
    if (index >= offset && rows.length < limit) {
      const axes = line.trim().split(/\s+/).map(Number);
      if (axes.length !== 3 || axes.some((axis) => !Number.isFinite(axis))) { rejected.push({ sample: index + 1, reason: "invalid_axis_values" }); index++; continue; }
      const sample = index + 1; const segment = segments.find((item) => sample >= item.from && sample <= item.to);
      rows.push({ sample, sampleIndex: sample, timestampMs: index * 20, originalTimestamp: null, x: axes[0], y: axes[1], z: axes[2], units: "g", magnitude: Math.hypot(...axes), ...(segment ? { labelId: segment.activityId, label: activityNames.get(segment.activityId) } : {}) });
    }
    index++; if (rows.length >= limit) break;
  }
  return { dataset: info, offset, limit, rows, rejected, nextOffset: rows.length === limit ? offset + rows.length : null };
}

function parseCsv(line: string) {
  const values: string[] = []; let value = ""; let quoted = false;
  for (let i = 0; i < line.length; i++) { const c = line[i]!; if (c === '"' && line[i + 1] === '"' && quoted) { value += '"'; i++; } else if (c === '"') quoted = !quoted; else if (c === "," && !quoted) { values.push(value); value = ""; } else value += c; }
  values.push(value); return values;
}

export function parseChunkQuery(url: URL) {
  const offsetText = url.searchParams.get("offset") ?? "0"; const limitText = url.searchParams.get("limit") ?? "100";
  if (!/^\d+$/.test(offsetText) || !/^\d+$/.test(limitText)) throw new Error("offset and limit must be non-negative integers");
  const offset = Number(offsetText); const limit = Number(limitText);
  if (!Number.isSafeInteger(offset) || offset > 50_000_000 || !Number.isSafeInteger(limit) || limit < 1 || limit > MAX_LIMIT) throw new Error("Requested dataset chunk is outside the allowed range");
  return { offset, limit };
}
