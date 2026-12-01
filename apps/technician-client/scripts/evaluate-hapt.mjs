import { createReadStream } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const dir = path.join(root, "moreData/clientData/smartphone+based+recognition+of+human+activities+and+postural+transitions");
const rawPath = path.join(dir, "RawData/acc_exp01_user01.txt");
const labelRanges = (await readFile(path.join(dir, "RawData/labels.txt"), "utf8")).trim().split(/\r?\n/).map((row) => row.trim().split(/\s+/).map(Number)).filter((row) => row[0] === 1 && row[1] === 1);
const map = (id) => [1, 2, 3].includes(id) ? "WALKING" : [4, 5, 6].includes(id) ? "STATIONARY" : "UNCERTAIN";
const samples = [];
for await (const line of createInterface({ input: createReadStream(rawPath), crlfDelay: Infinity })) {
  const [x, y, z] = line.trim().split(/\s+/).map(Number);
  samples.push({ x, y, z });
}
const confusion = { STATIONARY: { STATIONARY: 0, WALKING: 0, UNCERTAIN: 0 }, WALKING: { STATIONARY: 0, WALKING: 0, UNCERTAIN: 0 }, UNCERTAIN: { STATIONARY: 0, WALKING: 0, UNCERTAIN: 0 } };
const thresholds = { stationaryVarianceMax: 0.00035, walkingVarianceMin: 0.0008, walkingChangeMin: 0.008, windowSize: 128, stepSize: 64 };
let evaluated = 0;
for (let start = 0; start + thresholds.windowSize <= samples.length; start += thresholds.stepSize) {
  const end = start + thresholds.windowSize;
  const labels = labelRanges.filter(([, , , first, last]) => first <= end && last >= start + 1);
  if (!labels.length) continue;
  const counts = new Map();
  for (const [, , id, first, last] of labels) {
    const count = Math.max(0, Math.min(end, last) - Math.max(start + 1, first) + 1);
    counts.set(id, (counts.get(id) ?? 0) + count);
  }
  const ranked = [...counts].sort((a, b) => b[1] - a[1]);
  if (ranked.length > 1 && ranked[0][1] === ranked[1][1]) continue;
  const truth = map(ranked[0][0]);
  const magnitudes = samples.slice(start, end).map(({ x, y, z }) => Math.sqrt(x*x+y*y+z*z));
  const mean = magnitudes.reduce((a,b)=>a+b,0)/magnitudes.length;
  const variance = magnitudes.reduce((a,b)=>a+(b-mean)**2,0)/magnitudes.length;
  const change = magnitudes.slice(1).reduce((a,b,i)=>a+Math.abs(b-magnitudes[i]),0)/(magnitudes.length-1);
  const predicted = variance <= thresholds.stationaryVarianceMax ? "STATIONARY" : variance >= thresholds.walkingVarianceMin && change >= thresholds.walkingChangeMin ? "WALKING" : "UNCERTAIN";
  confusion[truth][predicted]++; evaluated++;
}
const correct = Object.entries(confusion).reduce((sum, [truth, row]) => sum + row[truth], 0);
const report = { dataset: "UCI HAPT #341", recording: "acc_exp01_user01.txt", labelsSource: "RawData/labels.txt", actualLabelMapping: { WALKING: [1, 2, 3], STATIONARY: [4, 5, 6], UNCERTAIN: [7, 8, 9, 10, 11, 12] }, evaluatedWindows: evaluated, accuracy: evaluated ? correct / evaluated : null, confusionMatrix: confusion, thresholds, window: { samples: 128, overlap: "50%", samplingHz: 50 }, limitations: ["Only one recording is evaluated; this is a deterministic threshold baseline, not a general activity model.", "The norm retains gravity and orientation effects; only magnitude changes and variance reduce their influence.", "Postural transitions share the UNCERTAIN output and are not separated by transition type.", "Overlapping windows are correlated and should not be interpreted as independent test observations."] };
const out = path.join(root, "apps/technician-client/public/data/evaluation-report.json");
await writeFile(out, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Evaluated ${evaluated} windows; accuracy ${(report.accuracy * 100).toFixed(1)}%.`);
