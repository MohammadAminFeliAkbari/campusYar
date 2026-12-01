import type { NetworkState, PendingOperation, SyncConflict } from "./types";
import { claimOperation, getAll, getOne, putOne, recoverInterruptedOperations, saveConflict } from "./storage";

const MAX_RETRIES = 5;
const BASE_RETRY_MS = 1_000;
const MAX_RETRY_MS = 30_000;
const REQUEST_TIMEOUT_MS = 12_000;
const retryDelay = (attempt: number) => Math.min(MAX_RETRY_MS, BASE_RETRY_MS * 2 ** Math.max(0, attempt - 1));

export class SyncHttpError extends Error {
  constructor(message: string, readonly status: number, readonly body?: { error?: { code?: string; message?: string; details?: Record<string, unknown> } }) { super(message); }
}
export interface SyncOptions { apiBase: string; getToken: () => string | undefined; onState?: (state: NetworkState) => void; timeoutMs?: number; maxRetries?: number; retryBaseMs?: number; retryMaxMs?: number }
export interface SyncSummary { processed: number; synced: number; retrying: number; failed: number; conflicts: number }
export interface NetworkSimulation { mode: "NONE" | "DISCONNECT" | "TIMEOUT" | "SERVER_ERROR" | "LOST_RESPONSE_AFTER_COMMIT" }

let state: NetworkState = typeof navigator !== "undefined" && !navigator.onLine ? "OFFLINE" : "ONLINE";
const stateListeners = new Set<(value: NetworkState) => void>();
let currentSync: Promise<SyncSummary> | undefined;

export function getNetworkState() { return state; }
export function subscribeNetworkState(listener: (state: NetworkState) => void) { stateListeners.add(listener); listener(state); return () => stateListeners.delete(listener); }
function setNetworkState(next: NetworkState, notify?: (state: NetworkState) => void) { state = next; notify?.(next); for (const listener of stateListeners) listener(next); }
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
    if (!response.ok) throw new SyncHttpError(body?.error?.message ?? "HTTP " + response.status, response.status, body);
    if (simulation.mode === "LOST_RESPONSE_AFTER_COMMIT") {
      await putOne("metadata", { id: "network-simulation", mode: "NONE" });
      throw new SyncHttpError("Simulated lost response after server confirmation; retry uses the same operation key", 0);
    }
    setNetworkState("ONLINE", options.onState);
    return body;
  } catch (error) {
    if (error instanceof SyncHttpError) { if (error.status === 0 || error.status >= 500) setNetworkState("OFFLINE", options.onState); throw error; }
    setNetworkState("OFFLINE", options.onState);
    if (error instanceof DOMException && error.name === "AbortError") throw new SyncHttpError("Request timed out; result may be unknown", 0);
    throw new SyncHttpError(error instanceof Error ? error.message : "Network request failed", 0);
  } finally { clearTimeout(timer); }
}

async function markSynced(operation: PendingOperation) {
  const syncedAt = new Date().toISOString();
  await putOne("operations", { ...operation, id: operation.operationId, state: "SYNCED", syncedAt, nextAttemptAt: undefined, lastError: undefined });
  if (operation.type === "CREATE_REPAIR_REPORT") {
    const draftId = operation.draftId ?? "report:" + operation.operationId;
    const draft = await getOne<Record<string, unknown> & { id: string; sync?: Record<string, unknown> }>("drafts", draftId);
    if (draft) await putOne("drafts", { ...draft, sync: { ...draft.sync, state: "SYNCED", syncedAt } });
  }
  if (operation.type === "SUBMIT_TELEMETRY") {
    const queued = await getOne<Record<string, unknown> & { id: string }>("telemetry", operation.operationId);
    if (queued) await putOne("telemetry", { ...queued, state: "SYNCED", syncedAt });
  }
}

async function recordFailure(operation: PendingOperation, error: SyncHttpError, summary: SyncSummary, options: SyncOptions) {
  const retryCount = operation.retryCount + 1;
  if (error.status === 409) {
    const latest = error.body?.error?.details?.latest;
    const conflict: SyncConflict = { id: operation.operationId, operationId: operation.operationId, localVersion: operation.payload, serverVersion: latest ?? null, serverVersionNumber: Number((latest as { version?: unknown } | undefined)?.version), reason: error.message, createdAt: new Date().toISOString() };
    await saveConflict(conflict);
    await putOne("operations", { ...operation, id: operation.operationId, state: "CONFLICT", retryCount, lastError: error.message });
    summary.conflicts++;
    return;
  }
  const permanent = [400, 401, 403, 404, 422].includes(error.status);
  const exhausted = retryCount >= (options.maxRetries ?? MAX_RETRIES);
  const delay = Math.min(options.retryMaxMs ?? MAX_RETRY_MS, (options.retryBaseMs ?? BASE_RETRY_MS) * 2 ** Math.max(0, retryCount - 1));
  const nextAttemptAt = permanent || exhausted ? undefined : Date.now() + delay;
  await putOne("operations", { ...operation, id: operation.operationId, state: permanent || exhausted ? "FAILED" : "PENDING", retryCount, nextAttemptAt, lastError: error.message });
  if (permanent || exhausted) summary.failed++; else summary.retrying++;
  if (!permanent && !exhausted) setTimeout(() => { void synchronize(options); }, delay);
  if (error.status === 401 || error.status === 403) setNetworkState("ONLINE");
}

export function synchronize(options: SyncOptions): Promise<SyncSummary> {
  if (currentSync) return currentSync;
  currentSync = (async () => {
    const summary: SyncSummary = { processed: 0, synced: 0, retrying: 0, failed: 0, conflicts: 0 };
    setNetworkState("RECONNECTING", options.onState);
    if (typeof navigator !== "undefined" && navigator.onLine === false) { setNetworkState("OFFLINE", options.onState); return summary; }
    setNetworkState("SYNCHRONIZING", options.onState);
    await recoverInterruptedOperations();
    const queue = (await getAll<PendingOperation & { id: string }>("operations"))
      .filter((operation) => operation.state === "PENDING" && (!operation.nextAttemptAt || operation.nextAttemptAt <= Date.now()))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    for (const candidate of queue) {
      const operation = await claimOperation(candidate.operationId);
      if (!operation) continue;
      summary.processed++;
      try { await request(operation, options); await markSynced(operation); summary.synced++; }
      catch (error) { await recordFailure(operation, error instanceof SyncHttpError ? error : new SyncHttpError("Unexpected synchronization failure", 0), summary, options); }
    }
  if (state !== "OFFLINE") setNetworkState("ONLINE", options.onState);
    return summary;
  })().finally(() => { currentSync = undefined; });
  return currentSync;
}

export async function resolveConflict(operationId: string, decision: "USE_SERVER" | "RETRY_LOCAL") {
  const operation = await getOne<PendingOperation & { id: string }>("operations", operationId);
  const conflict = await getOne<SyncConflict>("conflicts", operationId);
  if (!operation || operation.state !== "CONFLICT" || !conflict) throw new Error("Synchronization conflict was not found");
  if (decision === "RETRY_LOCAL") {
    const payload = operation.payload && typeof operation.payload === "object" ? { ...operation.payload as Record<string, unknown>, baseVersion: conflict.serverVersionNumber } : operation.payload;
    await putOne("operations", { ...operation, id: operationId, payload, state: "PENDING", createdAt: new Date().toISOString(), retryCount: 0, nextAttemptAt: undefined, lastError: undefined, baseVersion: conflict.serverVersionNumber });
  } else {
    await putOne("operations", { ...operation, id: operationId, state: "FAILED", lastError: "User chose to keep the server version" });
  }
  await putOne("conflicts", { ...conflict, resolution: decision });
}

export { MAX_RETRIES, retryDelay };
