import type { NetworkState, PendingOperation, SyncConflict } from "./types";
import { claimOperation, flushDatasetTelemetry, getAll, getOne, notifyLocalChange, putOne, recoverInterruptedOperations, saveConflict } from "./storage";

const MAX_RETRIES = 5;
const BASE_RETRY_MS = 1_000;
const MAX_RETRY_MS = 30_000;
const REQUEST_TIMEOUT_MS = 12_000;
const retryDelay = (attempt: number) => Math.min(MAX_RETRY_MS, BASE_RETRY_MS * 2 ** Math.max(0, attempt - 1));
const retryDelayWithJitter = (attempt: number) => Math.round(retryDelay(attempt) * (0.75 + Math.random() * 0.5));

export class SyncHttpError extends Error {
  constructor(message: string, readonly status: number, readonly body?: { error?: { code?: string; message?: string; details?: Record<string, unknown> } }, readonly retryAfterMs?: number) { super(message); }
}
export interface SyncOptions { apiBase: string; getToken: () => string | undefined; onState?: (state: NetworkState) => void; timeoutMs?: number; maxRetries?: number; retryBaseMs?: number; retryMaxMs?: number }
export interface SyncSummary { processed: number; synced: number; retrying: number; failed: number; conflicts: number }
export interface NetworkSimulation { mode: "NONE" | "DISCONNECT" | "TIMEOUT" | "SERVER_ERROR" | "LOST_RESPONSE_AFTER_COMMIT" }

let state: NetworkState = typeof navigator !== "undefined" && !navigator.onLine ? "OFFLINE" : "ONLINE";
const stateListeners = new Set<(value: NetworkState) => void>();
let currentSync: Promise<SyncSummary> | undefined;
let rerunRequested = false;
const retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
function scheduleRetry(operationId: string, delayMs: number, options: SyncOptions) {
  if (retryTimers.has(operationId)) return;
  const timer = setTimeout(() => { retryTimers.delete(operationId); void synchronize(options); }, Math.max(0, delayMs));
  retryTimers.set(operationId, timer);
}

export function getNetworkState() { return state; }
export function subscribeNetworkState(listener: (state: NetworkState) => void) { stateListeners.add(listener); listener(state); return () => stateListeners.delete(listener); }
export function setNetworkState(next: NetworkState, notify?: (state: NetworkState) => void) { state = next; notify?.(next); for (const listener of stateListeners) listener(next); }
export async function setNetworkSimulation(simulation: NetworkSimulation) { await putOne("metadata", { id: "network-simulation", ...simulation }); }
export async function getNetworkSimulation(): Promise<NetworkSimulation> { return (await getOne<NetworkSimulation & { id: string }>("metadata", "network-simulation")) ?? { mode: "NONE" }; }

async function request(operation: PendingOperation, options: SyncOptions) {
  const simulation = await getNetworkSimulation();
  if (simulation.mode === "DISCONNECT") throw new SyncHttpError("Development simulation: network disconnected", 0);
  if (typeof navigator !== "undefined" && navigator.onLine === false) throw new SyncHttpError("Browser reports offline", 0);
  const token = options.getToken();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? REQUEST_TIMEOUT_MS);
  if (simulation.mode === "TIMEOUT") setTimeout(() => controller.abort(), 1);
  try {
    let response: Response;
    if (simulation.mode === "SERVER_ERROR") response = Response.json({ error: { code: "SIMULATED_SERVER_ERROR", message: "Development-only simulated 503" } }, { status: 503 });
    else {
      const headers: Record<string, string> = { "Content-Type": "application/json", "Idempotency-Key": operation.idempotencyKey, "X-Request-ID": operation.requestId };
      if (token) headers.Authorization = "Bearer " + token;
      response = await fetch(new URL(operation.url, options.apiBase).toString(), {
      method: operation.method,
      signal: controller.signal,
      credentials: "include",
      headers,
      body: JSON.stringify(operation.payload),
      });
    }
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const retryHeader = response.headers.get("Retry-After");
      const retryAfterMs = retryHeader ? (Number.isFinite(Number(retryHeader)) ? Number(retryHeader) * 1000 : Math.max(0, Date.parse(retryHeader) - Date.now())) : undefined;
      if (response.status === 401 && typeof window !== "undefined") window.dispatchEvent(new CustomEvent("technician:unauthorized"));
      throw new SyncHttpError(body?.error?.message ?? "HTTP " + response.status, response.status, body, retryAfterMs);
    }
    if (simulation.mode === "LOST_RESPONSE_AFTER_COMMIT") {
      await putOne("metadata", { id: "network-simulation", mode: "NONE" });
      throw new SyncHttpError("Simulated lost response after server confirmation; retry uses the same operation key", 0);
    }
    setNetworkState("ONLINE", options.onState);
    return body;
  } catch (error) {
    if (error instanceof SyncHttpError) {
      if (error.status === 401) setNetworkState("AUTH_REQUIRED", options.onState);
      else if (error.status === 0 || error.status >= 500) setNetworkState(typeof navigator !== "undefined" && navigator.onLine === false ? "OFFLINE" : "SERVER_UNAVAILABLE", options.onState);
      throw error;
    }
    setNetworkState(typeof navigator !== "undefined" && navigator.onLine === false ? "OFFLINE" : "SERVER_UNAVAILABLE", options.onState);
    if (error instanceof DOMException && error.name === "AbortError") throw new SyncHttpError("Request timed out; result may be unknown", 0);
    throw new SyncHttpError(error instanceof Error ? error.message : "Network request failed", 0);
  } finally { clearTimeout(timer); }
}

async function markSynced(operation: PendingOperation, serverResponse: unknown, options: SyncOptions): Promise<boolean> {
  const syncedAt = new Date().toISOString();
  const responseRecord = serverResponse && typeof serverResponse === "object" ? serverResponse as { status?: string; version?: number; id?: string; telemetry?: { id?: string }; results?: Array<{ telemetry?: { id?: string } }> } : {};
  let allTelemetryAccepted = true;
  const db = (await import("./database/offline-db")).getOfflineDatabase();
  await db.transaction("rw", [db.operations, db.missions, db.drafts, db.telemetry, db.repairReports, db.metadata], async () => {
  if (operation.type === "SUBMIT_TELEMETRY") {
    const ids = operation.telemetryIds ?? [operation.operationId];
    const explicitAccepted = responseRecord.results?.map((result) => Boolean(result.telemetry?.id)) ?? (responseRecord.telemetry?.id ? [true] : []);
    for (let index = 0; index < ids.length; index++) {
      const accepted = explicitAccepted[index] === true;
      if (!accepted) { allTelemetryAccepted = false; continue; }
      const queued = await db.telemetry.get(ids[index]!);
      if (queued) await db.telemetry.put({ ...queued, state: "SYNCED", status: "SYNCED", syncedAt });
    }
    if (explicitAccepted.length < ids.length) allTelemetryAccepted = false;
  }
  await db.operations.put({ ...operation, id: operation.operationId, state: allTelemetryAccepted ? "SYNCED" : "PENDING", status: allTelemetryAccepted ? "SYNCED" : "PENDING", syncedAt: allTelemetryAccepted ? syncedAt : undefined, nextAttemptAt: allTelemetryAccepted ? undefined : Date.now() + retryDelay(1), nextRetryAt: allTelemetryAccepted ? undefined : Date.now() + retryDelay(1), lastError: allTelemetryAccepted ? undefined : "Backend did not explicitly accept every telemetry event" });
  if (operation.type === "UPDATE_REQUEST_STATUS" && operation.aggregateId) {
    const mission = await db.missions.get(operation.aggregateId);
    if (mission) {
      const dependent = (await db.operations.where("aggregateId").equals(operation.aggregateId).filter((item) => item.type === "UPDATE_REQUEST_STATUS" && item.state === "PENDING").toArray()).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))[0];
      await db.missions.put({ ...mission, status: responseRecord.status ?? mission.status, localStatus: dependent ? mission.localStatus : undefined, localUpdatedAt: dependent ? mission.localUpdatedAt : undefined, localSyncState: dependent ? "PENDING" : undefined, version: responseRecord.version ?? mission.version, updatedAt: syncedAt, lastSyncedAt: syncedAt });
      if (typeof responseRecord.version === "number") {
        if (dependent) {
          const payload = dependent.payload && typeof dependent.payload === "object" ? { ...dependent.payload as Record<string, unknown>, baseVersion: responseRecord.version } : dependent.payload;
          await db.operations.put({ ...dependent, baseVersion: responseRecord.version, payload });
        }
      }
    }
  }
  if (operation.type === "CREATE_REPAIR_REPORT") {
    const draftId = operation.draftId ?? "report:" + operation.operationId;
    const draft = await db.drafts.get(draftId) as (Record<string, unknown> & { id: string; sync?: Record<string, unknown> }) | undefined;
    if (draft) await db.drafts.put({ ...draft, sync: { ...draft.sync, state: "SYNCED", syncedAt } });
      if (operation.draftId && draft) await db.repairReports.put({ id: operation.draftId, ...(operation.userId ? { userId: operation.userId } : {}), maintenanceRequestId: String(draft.maintenanceRequestId), summary: String(draft.summary), partsUsed: draft.partsUsed as string[], laborMinutes: draft.laborMinutes as number | undefined, createdAt: String(draft.createdAt), syncStatus: "SYNCED", serverId: responseRecord.id ?? null });
  }
  await db.metadata.put({ id: "last-successful-sync", value: syncedAt });
  });
  notifyLocalChange();
  if (!allTelemetryAccepted) scheduleRetry(operation.operationId, retryDelay(1), options);
  return allTelemetryAccepted;
}

async function recordFailure(operation: PendingOperation, error: SyncHttpError, summary: SyncSummary, options: SyncOptions) {
  const retryCount = operation.retryCount + 1;
  if (error.status === 409) {
    const latest = error.body?.error?.details?.latest;
    const latestVersion = (latest as { version?: unknown } | undefined)?.version;
    const conflictKind = (error.body?.error?.details?.conflict as { kind?: unknown } | undefined)?.kind;
    const conflict: SyncConflict = { id: operation.operationId, userId: operation.userId, operationId: operation.operationId, aggregateId: operation.aggregateId, missionId: operation.aggregateId, localVersion: operation.payload, serverVersion: latest ?? null, ...(typeof latestVersion === "number" ? { serverVersionNumber: latestVersion } : {}), localBaseVersion: operation.baseVersion, conflictType: typeof conflictKind === "string" ? conflictKind : "VERSION_MISMATCH", reason: error.message, createdAt: new Date().toISOString() };
    await saveConflict(conflict);
    await putOne("operations", { ...operation, id: operation.operationId, state: "CONFLICT", retryCount, lastError: error.message });
    if (operation.type === "UPDATE_REQUEST_STATUS" && operation.aggregateId) await updateMissionSyncState(operation.aggregateId, "CONFLICT");
    if (operation.type === "CREATE_REPAIR_REPORT" && operation.draftId) await updateReportSyncState(operation.draftId, "CONFLICT", error.message);
    if (operation.type === "SUBMIT_TELEMETRY") for (const id of operation.telemetryIds ?? [operation.operationId]) {
      const queued = await getOne<Record<string, unknown> & { id: string }>("telemetry", id);
      if (queued) await putOne("telemetry", { ...queued, state: "CONFLICT", status: "CONFLICT", lastError: error.message });
    }
    summary.conflicts++;
    return;
  }
  const authenticationPaused = error.status === 401;
  const permanent = [400, 403, 404, 422].includes(error.status);
  const exhausted = retryCount >= (options.maxRetries ?? MAX_RETRIES);
  const delay = error.status === 429 && error.retryAfterMs !== undefined ? error.retryAfterMs : Math.min(options.retryMaxMs ?? MAX_RETRY_MS, Math.round((options.retryBaseMs ?? BASE_RETRY_MS) * 2 ** Math.max(0, retryCount - 1) * (0.75 + Math.random() * 0.5)));
  const nextAttemptAt = permanent || exhausted || authenticationPaused ? undefined : Date.now() + delay;
  await putOne("operations", { ...operation, id: operation.operationId, state: permanent || exhausted ? "FAILED" : "PENDING", status: permanent || exhausted ? "FAILED" : "PENDING", retryCount, nextAttemptAt, nextRetryAt: nextAttemptAt, lastError: error.message });
  if (operation.type === "UPDATE_REQUEST_STATUS" && operation.aggregateId) await updateMissionSyncState(operation.aggregateId, permanent || exhausted ? "FAILED" : "PENDING");
  if (operation.type === "CREATE_REPAIR_REPORT" && operation.draftId) await updateReportSyncState(operation.draftId, permanent || exhausted ? "FAILED" : "PENDING", error.message);
  if ((permanent || exhausted) && operation.type === "SUBMIT_TELEMETRY") for (const id of operation.telemetryIds ?? [operation.operationId]) {
    const queued = await getOne<Record<string, unknown> & { id: string }>("telemetry", id);
    if (queued) await putOne("telemetry", { ...queued, state: "FAILED", status: "FAILED", retryCount, lastError: error.message });
  }
  if (permanent || exhausted) summary.failed++; else summary.retrying++;
  if (!permanent && !exhausted && !authenticationPaused) scheduleRetry(operation.operationId, delay, options);
  if (error.status === 401) setNetworkState("AUTH_REQUIRED", options.onState);
  else if (error.status === 403) setNetworkState("ONLINE", options.onState);
}

async function updateReportSyncState(draftId: string, state: "PENDING" | "FAILED" | "CONFLICT", error?: string) {
  const db = (await import("./database/offline-db")).getOfflineDatabase();
  await db.transaction("rw", db.drafts, db.repairReports, async () => {
    const draft = await db.drafts.get(draftId) as Record<string, unknown> & { id: string; sync?: Record<string, unknown> } | undefined;
    if (draft) await db.drafts.put({ ...draft, sync: { ...draft.sync, state, lastError: error } });
    const report = await db.repairReports.get(draftId);
    if (report) await db.repairReports.put({ ...report, syncStatus: state });
  });
}

async function updateMissionSyncState(missionId: string, state: "PENDING" | "FAILED" | "CONFLICT") {
  const db = (await import("./database/offline-db")).getOfflineDatabase();
  await db.missions.update(missionId, { localSyncState: state });
}

export function synchronize(options: SyncOptions): Promise<SyncSummary> {
  if (currentSync) return currentSync;
  const run = async () => {
    const previousState = state;
    rerunRequested = false;
    const summary: SyncSummary = { processed: 0, synced: 0, retrying: 0, failed: 0, conflicts: 0 };
    setNetworkState("RECONNECTING", options.onState);
    if (typeof navigator !== "undefined" && navigator.onLine === false) { setNetworkState("OFFLINE", options.onState); return summary; }
    setNetworkState("SYNCHRONIZING", options.onState);
    await recoverInterruptedOperations();
    await flushDatasetTelemetry();
    const allOperations = (await getAll<PendingOperation & { id: string }>("operations"))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.operationId.localeCompare(b.operationId));
    const initialIds = new Set(allOperations.map((operation) => operation.operationId));
    const queues = [allOperations.filter((operation) => operation.type !== "SUBMIT_TELEMETRY"), allOperations.filter((operation) => operation.type === "SUBMIT_TELEMETRY")];
    let authenticationPaused = false;
    for (const queue of queues) {
      const blockedAggregates = new Set<string>();
      for (const candidate of queue) {
      const aggregateId = candidate.aggregateId ?? candidate.url?.match(/\/requests\/([^/]+)/)?.[1];
      if (aggregateId && blockedAggregates.has(aggregateId)) continue;
      if (candidate.state === "SYNCED") continue;
      if (candidate.state !== "PENDING" || (candidate.nextAttemptAt && candidate.nextAttemptAt > Date.now())) {
        if (aggregateId) blockedAggregates.add(aggregateId);
        if (candidate.state === "PENDING" && candidate.nextAttemptAt && candidate.nextAttemptAt > Date.now()) scheduleRetry(candidate.operationId, candidate.nextAttemptAt - Date.now(), options);
        if (candidate.state === "SYNCING" && candidate.syncLeaseUntil && candidate.syncLeaseUntil > Date.now()) scheduleRetry(candidate.operationId, candidate.syncLeaseUntil - Date.now() + 10, options);
        continue;
      }
      const operation = await claimOperation(candidate.operationId);
      if (!operation) { if (aggregateId) blockedAggregates.add(aggregateId); continue; }
      summary.processed++;
      try { const response = await request(operation, options); if (await markSynced(operation, response, options)) summary.synced++; else summary.retrying++; }
      catch (error) {
        const syncError = error instanceof SyncHttpError ? error : new SyncHttpError("Unexpected synchronization failure", 0);
        await recordFailure(operation, syncError, summary, options);
        if (aggregateId) blockedAggregates.add(aggregateId);
        if (syncError.status === 401) { authenticationPaused = true; break; }
        if (syncError.status === 429 || syncError.status === 0 || syncError.status >= 500) break;
      }
      }
      if (authenticationPaused) break;
    }
    if (!authenticationPaused) {
      const latest = await getAll<PendingOperation & { id: string }>("operations");
      rerunRequested = latest.some((operation) => !initialIds.has(operation.operationId) && operation.state === "PENDING" && (!operation.nextAttemptAt || operation.nextAttemptAt <= Date.now()));
    }
  if (state === "SYNCHRONIZING" || state === "RECONNECTING") setNetworkState(previousState, options.onState);
    return summary;
  };
  currentSync = (async () => {
    const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
    return locks ? locks.request("campusyar-technician-sync", { mode: "exclusive" }, run) : run();
  })().finally(() => {
    currentSync = undefined;
    if (rerunRequested) { rerunRequested = false; queueMicrotask(() => { void synchronize(options); }); }
  });
  return currentSync;
}

export async function resolveConflict(operationId: string, decision: "USE_SERVER" | "RETRY_LOCAL") {
  const db = (await import("./database/offline-db")).getOfflineDatabase();
  const operation = await db.operations.get(operationId) as (PendingOperation & { id: string }) | undefined;
  const conflict = await db.conflicts.get(operationId) as (SyncConflict & { serverData?: unknown; localData?: unknown; serverVersion?: number | null }) | undefined;
  if (!operation || operation.state !== "CONFLICT" || !conflict) throw new Error("Synchronization conflict was not found");
  const serverData = conflict.serverData ?? (typeof conflict.serverVersion === "object" ? conflict.serverVersion : null);
  const serverVersionNumber = typeof conflict.serverVersion === "number" ? conflict.serverVersion : conflict.serverVersionNumber;
  const localData = conflict.localData ?? conflict.localVersion;
  if (decision === "RETRY_LOCAL" && typeof serverVersionNumber !== "number") throw new Error("سرور نسخه فعلی را برنگرداند؛ تغییر محلی را نمی‌توان با اطمینان بازپایه‌گذاری کرد.");
  if (decision === "USE_SERVER" && (!serverData || typeof serverData !== "object")) throw new Error("نسخه سرور در پاسخ تعارض موجود نیست؛ نمی‌توان آن را به‌عنوان داده محلی پذیرفت.");
  await db.transaction("rw", db.operations, db.conflicts, db.missions, async () => {
    const resolvedAt = new Date().toISOString();
    if (decision === "RETRY_LOCAL") {
      const newId = crypto.randomUUID();
      const payload = localData && typeof localData === "object" ? { ...localData as Record<string, unknown>, baseVersion: serverVersionNumber } : operation.payload;
      await db.operations.put({ ...operation, id: newId, operationId: newId, payload, state: "PENDING", status: "PENDING", createdAt: operation.createdAt, updatedAt: resolvedAt, retryCount: 0, nextAttemptAt: undefined, nextRetryAt: undefined, lastError: undefined, baseVersion: serverVersionNumber, idempotencyKey: crypto.randomUUID(), requestId: crypto.randomUUID() });
      await db.operations.put({ ...operation, state: "FAILED", status: "FAILED", updatedAt: resolvedAt, lastError: "Superseded by explicit conflict rebase" });
      if (operation.aggregateId) await db.missions.update(operation.aggregateId, { localSyncState: "PENDING" });
    } else {
      await db.operations.put({ ...operation, state: "FAILED", status: "FAILED", updatedAt: resolvedAt, lastError: "User chose to keep the server version" });
      if (operation.aggregateId && serverData && typeof serverData === "object") {
        const server = serverData as Record<string, unknown>; const local = await db.missions.get(operation.aggregateId);
        if (local) await db.missions.put({ ...local, ...server, id: operation.aggregateId, localStatus: undefined, localUpdatedAt: undefined, localSyncState: undefined, lastSyncedAt: resolvedAt });
      }
    }
    await db.conflicts.update(operationId, { resolvedAt, resolution: decision });
  });
  notifyLocalChange();
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("campusyar:sync-requested"));
}

export { MAX_RETRIES, retryDelay };
