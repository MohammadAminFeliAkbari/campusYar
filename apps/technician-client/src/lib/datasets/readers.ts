import type { AccelerometerRecord, GPSRecord } from "./types";

export interface ActivityLabelSegment { experiment: number; user: number; activityId: number; startSample: number; endSample: number }
export interface DatasetMetadata { dataset: string; samplingHz?: number; timezone?: string; [key: string]: unknown }

/** Splits arbitrarily sized byte chunks without buffering the complete source file. */
export async function* readLines(stream: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      pending += decoder.decode(value, { stream: true });
      const parts = pending.split(/\r?\n/);
      pending = parts.pop() ?? "";
      yield* parts;
    }
    pending += decoder.decode();
    if (pending) yield pending;
  } finally { reader.releaseLock(); }
}

function parseCsvRow(line: string): string[] {
  const values: string[] = []; let value = ""; let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i]!;
    if (char === '"' && line[i + 1] === '"' && quoted) { value += '"'; i++; }
    else if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) { values.push(value); value = ""; }
    else value += char;
  }
  values.push(value);
  return values;
}

export async function* readGpsCsv(stream: ReadableStream<Uint8Array>): AsyncGenerator<GPSRecord> {
  let headers: string[] | undefined;
  let lineNumber = 1;
  for await (const line of readLines(stream)) {
    lineNumber++;
    if (!headers) { headers = parseCsvRow(line).map((header) => header.trim()); continue; }
    if (!line.trim()) continue;
    const values = parseCsvRow(line);
    const row = Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ""]));
    const latitude = Number(row.latitude); const longitude = Number(row.longitude);
    const timestampValid = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(row.time) && !Number.isNaN(Date.parse(`${row.time.replace(" ", "T")}Z`));
    if (!row.id || !row.track_id || !timestampValid || !Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      throw new Error(`Invalid GPS source row ${lineNumber} (record ${row.id || "unknown"}): missing or out-of-range required fields`);
    }
    yield { timestamp: row.time, latitude, longitude, sourceRecordId: row.id, trackId: row.track_id, simulated: false };
  }
}

export async function* readAccelerometerText(stream: ReadableStream<Uint8Array>, experiment: number, user: number, samplingHz = 50): AsyncGenerator<AccelerometerRecord> {
  let sample = 0;
  for await (const line of readLines(stream)) {
    if (!line.trim()) continue;
    sample++;
    const axes = line.trim().split(/\s+/).map(Number);
    if (axes.length !== 3 || axes.some((axis) => !Number.isFinite(axis))) throw new Error(`Invalid acceleration sample ${sample}`);
    yield { timestampMs: Math.round((sample - 1) * 1000 / samplingHz), timeBasis: "derived_replay_relative_from_50Hz_sampling_rate", x: axes[0]!, y: axes[1]!, z: axes[2]!, sourceRecordId: `acc_exp${String(experiment).padStart(2, "0")}_user${String(user).padStart(2, "0")}:${sample}`, sourceSampleNumber: sample, originalTimestamp: null, simulated: false };
  }
}

export async function* readLabelFile(stream: ReadableStream<Uint8Array>): AsyncGenerator<ActivityLabelSegment> {
  for await (const line of readLines(stream)) {
    if (!line.trim()) continue;
    const fields = line.trim().split(/\s+/).map(Number);
    if (fields.length !== 5 || fields.some((field) => !Number.isInteger(field))) throw new Error("Invalid HAPT activity label row");
    yield { experiment: fields[0]!, user: fields[1]!, activityId: fields[2]!, startSample: fields[3]!, endSample: fields[4]! };
  }
}

export function parseActivityNames(text: string): Map<number, string> {
  return new Map(text.split(/\r?\n/).filter(Boolean).map((line) => { const match = line.trim().match(/^(\d+)\s+(\S+)/); if (!match) throw new Error(`Invalid activity label: ${line}`); return [Number(match[1]), match[2]!]; }));
}

export function normalizeMetadata(value: DatasetMetadata): DatasetMetadata {
  if (!value.dataset.trim()) throw new Error("Dataset metadata must name its source");
  return { ...value };
}

export async function readDatasetMetadata(stream: ReadableStream<Uint8Array>): Promise<DatasetMetadata> {
  let text = "";
  for await (const line of readLines(stream)) text += `${line}\n`;
  try { return normalizeMetadata(JSON.parse(text) as DatasetMetadata); }
  catch (error) { throw new Error("Dataset metadata must be valid JSON with a dataset name", { cause: error }); }
}
