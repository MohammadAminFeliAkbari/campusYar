export type TemperatureState = "normal" | "warm" | "critical";
export type TransmissionMode = "FIXED" | "ADAPTIVE";
export interface PowerPolicyConfig { lowBatteryPercent: number; warmTemperatureC: number; criticalTemperatureC: number; normalSamplingIntervalMs: number; lowBatterySamplingIntervalMs: number; warmSamplingIntervalMs: number; criticalSamplingIntervalMs: number; normalBatchSize: number; lowBatteryBatchSize: number; urgentBatchSize: number }
export const defaultPowerPolicy: PowerPolicyConfig = { lowBatteryPercent: 20, warmTemperatureC: 38, criticalTemperatureC: 43, normalSamplingIntervalMs: 1_000, lowBatterySamplingIntervalMs: 4_000, warmSamplingIntervalMs: 2_000, criticalSamplingIntervalMs: 8_000, normalBatchSize: 10, lowBatteryBatchSize: 30, urgentBatchSize: 5 };
export interface PolicyDecision { temperatureState: TemperatureState; samplingIntervalMs: number; recordsPerBatch: number; transmissionIntervalMs: number; reason: string[]; activeUrgentMission: boolean; batterySaver: boolean }

export function decidePowerPolicy(batteryPercent: number, temperatureC: number, activeUrgentMission: boolean, config = defaultPowerPolicy): PolicyDecision {
  const temperatureState: TemperatureState = temperatureC >= config.criticalTemperatureC ? "critical" : temperatureC >= config.warmTemperatureC ? "warm" : "normal";
  const batterySaver = batteryPercent <= config.lowBatteryPercent;
  let samplingIntervalMs = config.normalSamplingIntervalMs;
  if (batterySaver) samplingIntervalMs = Math.max(samplingIntervalMs, config.lowBatterySamplingIntervalMs);
  if (temperatureState === "warm") samplingIntervalMs = Math.max(samplingIntervalMs, config.warmSamplingIntervalMs);
  if (temperatureState === "critical") samplingIntervalMs = Math.max(samplingIntervalMs, config.criticalSamplingIntervalMs);
  if (activeUrgentMission) samplingIntervalMs = Math.min(samplingIntervalMs, config.normalSamplingIntervalMs);
  const recordsPerBatch = activeUrgentMission ? config.urgentBatchSize : batterySaver ? config.lowBatteryBatchSize : temperatureState === "normal" ? config.normalBatchSize : config.lowBatteryBatchSize;
  const reason = [batterySaver ? "low_battery" : "battery_normal", `temperature_${temperatureState}`, activeUrgentMission ? "urgent_freshness_override" : "no_urgent_mission"];
  return { temperatureState, samplingIntervalMs, recordsPerBatch, transmissionIntervalMs: samplingIntervalMs * recordsPerBatch, reason, activeUrgentMission, batterySaver };
}

export function selectAdaptiveRecords<T extends { simulation?: { batteryLevel?: number; temperatureC?: number } }>(records: T[], activeUrgentMission: boolean, config = defaultPowerPolicy) {
  const selected: T[] = []; const changes: Array<{ atRecord: number; policy: PolicyDecision }> = []; let previousKey = "";
  records.forEach((record, index) => {
    const policy = decidePowerPolicy(record.simulation?.batteryLevel ?? 100, record.simulation?.temperatureC ?? 25, activeUrgentMission, config);
    const key = `${policy.samplingIntervalMs}/${policy.recordsPerBatch}/${policy.temperatureState}`;
    if (key !== previousKey) { changes.push({ atRecord: index, policy }); previousKey = key; }
    if (activeUrgentMission || index % Math.max(1, Math.ceil(policy.samplingIntervalMs / config.normalSamplingIntervalMs)) === 0) selected.push(record);
  });
  return { records: selected, policyChanges: changes };
}

export function compareTransmissionCounts(totalRecords: number, adaptiveRecords: number, adaptiveBatchSize: number) {
  const fixedRequests = totalRecords;
  const adaptiveRequests = Math.ceil(adaptiveRecords / adaptiveBatchSize);
  const batches = adaptiveRequests;
  return { totalRecords, fixedRequests, adaptiveRequests, batches, reductionPercentage: fixedRequests === 0 ? 0 : ((fixedRequests - adaptiveRequests) / fixedRequests) * 100 };
}

export function planAdaptiveBatches<T extends { simulation?: { batteryLevel?: number; temperatureC?: number } }>(records: T[], activeUrgentMission: boolean, config = defaultPowerPolicy) {
  const selection = selectAdaptiveRecords(records, activeUrgentMission, config);
  const batches: T[][] = [];
  for (let offset = 0; offset < selection.records.length;) {
    const first = selection.records[offset]!;
    const policy = decidePowerPolicy(first.simulation?.batteryLevel ?? 100, first.simulation?.temperatureC ?? 25, activeUrgentMission, config);
    const batch = selection.records.slice(offset, offset + policy.recordsPerBatch);
    batches.push(batch);
    offset += batch.length;
  }
  return { ...selection, batches };
}
