import type { LocalCounts, PendingOperation, RepairDraft, SyncConflict } from "./types";

const DATABASE = "campusyar-technician";
const VERSION = 1;
const STORES = ["drafts", "operations", "telemetry", "conflicts", "metadata", "replay"] as const;
type StoreName = typeof STORES[number];

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("IndexedDB is unavailable in this environment"));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      for (const name of STORES) if (!database.objectStoreNames.contains(name)) database.createObjectStore(name, { keyPath: "id" });
      const operations = request.transaction!.objectStore("operations");
      if (!operations.indexNames.contains("createdAt")) operations.createIndex("createdAt", "createdAt");
      if (!operations.indexNames.contains("state")) operations.createIndex("state", "state");
      if (!request.transaction!.objectStore("telemetry").indexNames.contains("createdAt")) request.transaction!.objectStore("telemetry").createIndex("createdAt", "createdAt");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open offline database"));
    request.onblocked = () => reject(new Error("Offline database upgrade is blocked by another tab"));
  });
}

async function transaction<T>(stores: StoreName[], mode: IDBTransactionMode, operation: (tx: IDBTransaction) => IDBRequest<T>): Promise<T> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    const request = operation(tx);
    let result: T;
    request.onsuccess = () => { result = request.result; };
    request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
    tx.oncomplete = () => { db.close(); resolve(result!); };
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed"));
  });
}

export const getAll = <T>(store: StoreName) => transaction<T[]>([store], "readonly", (tx) => tx.objectStore(store).getAll());
export const getOne = <T>(store: StoreName, id: string) => transaction<T | undefined>([store], "readonly", (tx) => tx.objectStore(store).get(id));
export const putOne = <T extends { id: string }>(store: StoreName, value: T) => transaction<IDBValidKey>([store], "readwrite", (tx) => tx.objectStore(store).put(value));
export const deleteOne = (store: StoreName, id: string) => transaction<undefined>([store], "readwrite", (tx) => tx.objectStore(store).delete(id));

export async function saveRepairDraft(input: Omit<RepairDraft, "createdAt" | "updatedAt" | "sync"> & Partial<Pick<RepairDraft, "createdAt" | "sync">>): Promise<RepairDraft> {
  const previous = await getOne<RepairDraft>("drafts", input.id);
  const now = new Date().toISOString();
  const contentChanged = !!previous && (previous.maintenanceRequestId !== input.maintenanceRequestId || previous.summary !== input.summary || JSON.stringify(previous.partsUsed) !== JSON.stringify(input.partsUsed) || previous.laborMinutes !== input.laborMinutes);
  const draft: RepairDraft = { ...input, createdAt: input.createdAt ?? previous?.createdAt ?? now, updatedAt: now, sync: input.sync ?? (contentChanged ? { state: "PENDING", retryCount: 0 } : previous?.sync) ?? { state: "PENDING", retryCount: 0 } };
  await putOne("drafts", draft);
  return draft;
}

export async function enqueueOperation(input: Omit<PendingOperation, "operationId" | "createdAt" | "retryCount" | "state"> & Partial<Pick<PendingOperation, "operationId" | "createdAt" | "retryCount" | "state">>): Promise<PendingOperation> {
  const operation: PendingOperation = { ...input, operationId: input.operationId ?? crypto.randomUUID(), createdAt: input.createdAt ?? new Date().toISOString(), retryCount: input.retryCount ?? 0, state: input.state ?? "PENDING" };
  await putOne("operations", { ...operation, id: operation.operationId });
  return operation;
}

export async function saveConflict(conflict: SyncConflict) { await putOne("conflicts", conflict); }
export async function enqueueTelemetry(event: unknown, options: { operationId?: string; idempotencyKey?: string; requestId?: string } = {}) {
  const operationId = options.operationId ?? crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const telemetry = { id: operationId, createdAt, event, state: "PENDING" as const };
  await putOne("telemetry", telemetry);
  return enqueueOperation({ operationId, type: "SUBMIT_TELEMETRY", url: "/api/telemetry", method: "POST", payload: event, createdAt, idempotencyKey: options.idempotencyKey ?? operationId, requestId: options.requestId ?? crypto.randomUUID() });
}
export async function retryFailedOperation(operationId: string) {
  const operation = await getOne<PendingOperation & { id: string }>("operations", operationId);
  if (!operation || operation.state !== "FAILED") throw new Error("Failed operation was not found");
  await putOne("operations", { ...operation, id: operationId, state: "PENDING", retryCount: 0, nextAttemptAt: undefined, lastError: undefined });
}
export async function getLocalCounts(): Promise<LocalCounts> {
  const operations = await getAll<PendingOperation & { id: string }>("operations");
  return operations.reduce<LocalCounts>((counts, operation) => { counts[operation.state]++; return counts; }, { PENDING: 0, SYNCING: 0, SYNCED: 0, FAILED: 0, CONFLICT: 0 });
}

/** Atomically claims an operation; separate tabs cannot claim a pending item twice. */
export async function claimOperation(id: string): Promise<PendingOperation | undefined> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("operations", "readwrite"); const store = tx.objectStore("operations"); const request = store.get(id);
    let claimed: PendingOperation | undefined;
    request.onsuccess = () => {
      const value = request.result as (PendingOperation & { id: string }) | undefined;
      if (value && value.state === "PENDING" && (!value.nextAttemptAt || value.nextAttemptAt <= Date.now())) {
        claimed = { ...value, state: "SYNCING", syncLeaseUntil: Date.now() + 30_000 }; store.put({ ...claimed, id });
      }
    };
    tx.oncomplete = () => { db.close(); resolve(claimed); };
    tx.onerror = tx.onabort = () => { db.close(); reject(tx.error ?? new Error("Could not claim queued operation")); };
  });
}

export async function recoverInterruptedOperations() {
  const operations = await getAll<PendingOperation & { id: string }>("operations");
  for (const operation of operations) if (operation.state === "SYNCING" && (!operation.syncLeaseUntil || operation.syncLeaseUntil <= Date.now())) await putOne("operations", { ...operation, id: operation.operationId, state: "PENDING", syncLeaseUntil: undefined, lastError: "Recovered after application restart" });
}
