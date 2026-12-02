import { getOfflineDatabase } from "./database/offline-db";
import type { LocalMission, PendingOperationRecord } from "./database/schema";
import type { LocalCounts, PendingOperation, RepairDraft, SyncConflict } from "./types";

const stores = ["missions", "drafts", "operations", "telemetry", "repairReports", "conflicts", "metadata", "replay"] as const;
type StoreName = typeof stores[number];

function quotaMessage(error: unknown): never {
  if (error instanceof DOMException && error.name === "QuotaExceededError") throw new Error("ذخیره‌سازی دستگاه پر شده است؛ داده‌های همگام‌شده قدیمی را پاک‌سازی کنید.");
  throw error;
}
const canonicalStores: Record<StoreName, string> = { missions: "missions", drafts: "drafts", operations: "pendingOperations", telemetry: "telemetryQueue", repairReports: "repairReports", conflicts: "syncConflicts", metadata: "metadata", replay: "datasetSessions" };
const table = (name: StoreName) => getOfflineDatabase().table(canonicalStores[name]);
async function activeUserId() { return (await getOfflineDatabase().metadata.get("active-user") as { value?: string } | undefined)?.value; }
export function notifyLocalChange() {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("campusyar:offline-change"));
  if (typeof BroadcastChannel !== "undefined") { const channel = new BroadcastChannel("campusyar-offline"); channel.postMessage("changed"); channel.close(); }
}
function requestSync() { if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("campusyar:sync-requested")); }
export const getAll = async <T>(store: StoreName) => {
  const records = await table(store).toArray() as Array<Record<string, unknown>>;
  const userId = await activeUserId();
  return (userId && !["metadata", "replay"].includes(store) ? records.filter((record) => record.userId === userId) : records) as T[];
};
export const getOne = async <T>(store: StoreName, id: string) => {
  const record = await table(store).get(id) as (Record<string, unknown> & { id: string }) | undefined;
  const userId = await activeUserId();
  if (record && userId && !["metadata", "replay"].includes(store) && record.userId !== userId) return undefined;
  return record as T | undefined;
};
export async function putOne<T extends { id: string }>(store: StoreName, value: T): Promise<void> {
  try { const userId = await activeUserId(); await table(store).put(userId && !["metadata", "replay"].includes(store) ? { ...value, userId } : value); notifyLocalChange(); } catch (error) { quotaMessage(error); }
}
export async function deleteOne(store: StoreName, id: string) {
  const userId = await activeUserId(); const current = await table(store).get(id) as { userId?: string } | undefined;
  if (userId && !["metadata", "replay"].includes(store) && current?.userId !== userId) return;
  await table(store).delete(id); notifyLocalChange();
}

export async function saveRepairDraft(input: Pick<RepairDraft, "id" | "maintenanceRequestId" | "summary" | "partsUsed"> & Partial<Pick<RepairDraft, "laborMinutes" | "createdAt" | "sync">>): Promise<RepairDraft> {
  const db = getOfflineDatabase(); const now = new Date().toISOString();
  try {
    return await db.transaction("rw", db.drafts, db.metadata, async () => {
      const userId = await activeUserId();
      const previous = await db.drafts.get(input.id) as (RepairDraft & { userId?: string }) | undefined;
      if (userId && previous?.userId && previous.userId !== userId) throw new Error("پیش‌نویس متعلق به کاربر دیگری است.");
      const contentChanged = !!previous && (previous.maintenanceRequestId !== input.maintenanceRequestId || previous.summary !== input.summary || JSON.stringify(previous.partsUsed) !== JSON.stringify(input.partsUsed) || previous.laborMinutes !== input.laborMinutes);
      const draft: RepairDraft & { userId?: string } = { ...input, ...(userId ? { userId } : {}), createdAt: input.createdAt ?? previous?.createdAt ?? now, updatedAt: now, sync: input.sync ?? (contentChanged ? { state: "PENDING", retryCount: 0 } : previous?.sync) ?? { state: "PENDING", retryCount: 0 } };
      await db.drafts.put(draft as unknown as Record<string, unknown> & { id: string }); notifyLocalChange(); return draft;
    });
  } catch (error) { quotaMessage(error); }
}

export async function enqueueOperation(input: Omit<PendingOperation, "operationId" | "createdAt" | "retryCount" | "state"> & Partial<Pick<PendingOperation, "operationId" | "createdAt" | "retryCount" | "state">>): Promise<PendingOperation> {
  const now = new Date().toISOString();
  const operation: PendingOperation = { ...input, operationId: input.operationId ?? crypto.randomUUID(), createdAt: input.createdAt ?? now, retryCount: input.retryCount ?? 0, state: input.state ?? "PENDING" };
  try { await putOne("operations", { ...operation, id: operation.operationId, updatedAt: now, status: operation.state, aggregateId: input.url.match(/\/requests\/([^/]+)/)?.[1] }); }
  catch (error) { quotaMessage(error); }
  requestSync(); return operation;
}

export async function queueRepairReport(draft: RepairDraft): Promise<PendingOperation> {
  const db = getOfflineDatabase(); const now = new Date().toISOString(); const operationId = crypto.randomUUID(); const userId = await activeUserId();
  const operation: PendingOperation = { operationId, draftId: draft.id, type: "CREATE_REPAIR_REPORT", url: `/api/requests/${encodeURIComponent(draft.maintenanceRequestId)}/reports`, method: "POST", payload: { summary: draft.summary, partsUsed: draft.partsUsed, ...(draft.laborMinutes !== undefined ? { laborMinutes: draft.laborMinutes } : {}) }, createdAt: now, updatedAt: now, retryCount: 0, state: "PENDING", idempotencyKey: crypto.randomUUID(), requestId: crypto.randomUUID() };
  try {
    const queued = await db.transaction("rw", db.drafts, db.operations, db.repairReports, async () => {
      const previous = await db.operations.toCollection().filter((item) => item.userId === userId && item.draftId === draft.id && (item.type === "CREATE_REPAIR_REPORT")).last() as (PendingOperation & { id: string }) | undefined;
      const samePayload = previous && JSON.stringify(previous.payload) === JSON.stringify(operation.payload);
      if (samePayload) return previous;
      if (previous && (previous.state === "PENDING" || previous.state === "SYNCING" || previous.state === "CONFLICT")) throw new Error("گزارش دیگری برای این پیش‌نویس هنوز در صف یا در تعارض است.");
      await db.drafts.put({ ...draft, ...(userId ? { userId } : {}), sync: { state: "PENDING", retryCount: 0 } });
      await db.repairReports.put({ id: draft.id, ...(userId ? { userId } : {}), maintenanceRequestId: draft.maintenanceRequestId, summary: draft.summary, partsUsed: draft.partsUsed, laborMinutes: draft.laborMinutes, createdAt: draft.createdAt, syncStatus: "PENDING", serverId: null });
      await db.operations.put({ ...operation, ...(userId ? { userId } : {}), id: operationId, status: "PENDING", aggregateType: "maintenanceRequest", aggregateId: draft.maintenanceRequestId });
      return operation;
    });
    notifyLocalChange(); requestSync();
    return queued;
  } catch (error) { quotaMessage(error); }
  return operation;
}

export async function saveConflict(conflict: SyncConflict) { await putOne("conflicts", { ...conflict, localData: conflict.localVersion, serverData: conflict.serverVersion, serverVersion: conflict.serverVersionNumber ?? null, localBaseVersion: conflict.localBaseVersion ?? null, resolvedAt: null, conflictType: conflict.conflictType ?? "VERSION_MISMATCH" }); }

export async function enqueueTelemetry(event: unknown, options: { operationId?: string; idempotencyKey?: string; requestId?: string } = {}) {
  const db = getOfflineDatabase(); const operationId = options.operationId ?? crypto.randomUUID(); const now = new Date().toISOString(); const userId = await activeUserId();
  try {
    await db.transaction("rw", db.telemetry, db.operations, async () => {
      const operation: PendingOperation = { operationId, userId, type: "SUBMIT_TELEMETRY", url: "/api/telemetry", method: "POST", payload: event, createdAt: now, updatedAt: now, retryCount: 0, state: "PENDING", idempotencyKey: options.idempotencyKey ?? crypto.randomUUID(), requestId: options.requestId ?? crypto.randomUUID() };
      const sample = event && typeof event === "object" ? event as Record<string, unknown> : {};
      await db.telemetry.put({ id: operationId, ...(userId ? { userId } : {}), createdAt: now, recordedAt: typeof sample.occurredAt === "string" ? sample.occurredAt : null, latitude: typeof sample.latitude === "number" ? sample.latitude : null, longitude: typeof sample.longitude === "number" ? sample.longitude : null, accuracyM: typeof sample.accuracyM === "number" ? sample.accuracyM : null, activityState: typeof sample.activityState === "string" ? sample.activityState : null, batteryLevel: typeof sample.batteryLevel === "number" ? sample.batteryLevel : null, temperatureC: typeof sample.temperatureC === "number" ? sample.temperatureC : null, source: typeof sample.source === "string" ? sample.source : null, maintenanceRequestId: typeof sample.maintenanceRequestId === "string" ? sample.maintenanceRequestId : null, event, state: "PENDING", status: "PENDING", retryCount: 0 });
      await db.operations.put({ ...operation, id: operationId, status: "PENDING" });
    });
    notifyLocalChange(); requestSync();
  } catch (error) { quotaMessage(error); }
  return operationId;
}

export async function enqueueTelemetryBatch(events: unknown[], options: { operationId?: string; idempotencyKey: string; requestId: string } ) {
  if (!events.length || events.length > 100) throw new Error("تعداد رکوردهای دسته تله‌متری باید بین ۱ تا ۱۰۰ باشد.");
  const db = getOfflineDatabase(); const operationId = options.operationId ?? crypto.randomUUID(); const now = new Date().toISOString(); const userId = await activeUserId();
  let queuedOperation: PendingOperation | undefined;
  try {
    await db.transaction("rw", db.telemetry, db.operations, async () => {
      const fresh: Array<{ event: unknown; id: string }> = [];
      for (const event of events) {
        const sample = event && typeof event === "object" ? event as Record<string, unknown> : {};
        const sourceId = typeof sample.id === "string" && sample.id.length > 0 ? sample.id : crypto.randomUUID();
        const proposedId = `${userId ?? "anonymous"}:${sourceId}`;
        if (!(await db.telemetry.get(proposedId))) fresh.push({ event: { ...sample, id: proposedId }, id: proposedId });
      }
      if (!fresh.length) return;
      const telemetryIds = fresh.map(({ id }) => id);
      const operation: PendingOperation = { operationId, telemetryIds, type: "SUBMIT_TELEMETRY", url: "/api/telemetry/batch", method: "POST", payload: { events: fresh.map(({ event }) => event) }, createdAt: now, updatedAt: now, retryCount: 0, state: "PENDING", idempotencyKey: options.idempotencyKey, requestId: options.requestId };
      queuedOperation = operation;
      await db.telemetry.bulkPut(fresh.map(({ event, id }) => {
        const sample = event && typeof event === "object" ? event as Record<string, unknown> : {};
        return { id, ...(userId ? { userId } : {}), createdAt: now, recordedAt: typeof sample.occurredAt === "string" ? sample.occurredAt : null, latitude: typeof sample.latitude === "number" ? sample.latitude : null, longitude: typeof sample.longitude === "number" ? sample.longitude : null, accuracyM: typeof sample.accuracyM === "number" ? sample.accuracyM : null, activityState: typeof sample.activityState === "string" ? sample.activityState : null, batteryLevel: typeof sample.batteryLevel === "number" ? sample.batteryLevel : null, temperatureC: typeof sample.temperatureC === "number" ? sample.temperatureC : null, source: typeof sample.source === "string" ? sample.source : null, maintenanceRequestId: typeof sample.maintenanceRequestId === "string" ? sample.maintenanceRequestId : null, event, state: "PENDING" as const, status: "PENDING" as const, retryCount: 0 };
      }));
      await db.operations.put({ ...operation, ...(userId ? { userId } : {}), id: operationId, status: "PENDING" });
    });
    if (queuedOperation) { notifyLocalChange(); requestSync(); }
  } catch (error) { quotaMessage(error); }
  return queuedOperation ?? { operationId, type: "SUBMIT_TELEMETRY", url: "/api/telemetry/batch", method: "POST", payload: { events: [] }, createdAt: now, updatedAt: now, retryCount: 0, state: "SYNCED", idempotencyKey: options.idempotencyKey, requestId: options.requestId, telemetryIds: [] };
}

/** Persist each replay event immediately. It becomes a batch operation only after
 * 50 unclaimed dataset events are available, or when an explicit flush runs. */
export async function persistDatasetTelemetry(event: Record<string, unknown>, flush = false): Promise<boolean> {
  if (typeof event.id !== "string" || !event.id) throw new Error("Dataset telemetry requires a stable event ID");
  const userId = await activeUserId(); const eventId = `${userId ?? "anonymous"}:${event.id}`; const normalizedEvent: Record<string, unknown> = { ...event, id: eventId }; const db = getOfflineDatabase(); const now = new Date().toISOString();
  try {
    await db.transaction("rw", db.telemetry, async () => {
      const existing = await db.telemetry.get(eventId);
      if (!existing) await db.telemetry.add({ id: eventId, ...(userId ? { userId } : {}), createdAt: now, recordedAt: typeof normalizedEvent.occurredAt === "string" ? normalizedEvent.occurredAt : null, latitude: typeof normalizedEvent.latitude === "number" ? normalizedEvent.latitude : null, longitude: typeof normalizedEvent.longitude === "number" ? normalizedEvent.longitude : null, accuracyM: typeof normalizedEvent.accuracyM === "number" ? normalizedEvent.accuracyM : null, activityState: typeof normalizedEvent.activityState === "string" ? normalizedEvent.activityState : null, batteryLevel: typeof normalizedEvent.batteryLevel === "number" ? normalizedEvent.batteryLevel : null, temperatureC: typeof normalizedEvent.temperatureC === "number" ? normalizedEvent.temperatureC : null, source: Array.isArray(normalizedEvent.source) ? normalizedEvent.source.join(",") : null, event: normalizedEvent, state: "PENDING", status: "PENDING", retryCount: 0 });
    });
  } catch (error) { quotaMessage(error); }
  notifyLocalChange();
  return queueDatasetTelemetryBatch(flush);
}

export async function flushDatasetTelemetry(): Promise<void> { await queueDatasetTelemetryBatch(true); }

async function queueDatasetTelemetryBatch(force: boolean): Promise<boolean> {
  const db = getOfflineDatabase(); const userId = await activeUserId(); let queued = false;
  await db.transaction("rw", db.telemetry, db.operations, async () => {
    const records = await db.telemetry.toArray() as Array<Record<string, unknown> & { id: string; userId?: string; status?: string; event: unknown }>;
    const linked = new Set((await db.operations.toArray()).flatMap((operation) => operation.telemetryIds ?? []));
    const ready = records.filter((row) => {
      const source = row.event && typeof row.event === "object" ? (row.event as Record<string, unknown>).source : null;
      const isDatasetEvent = Array.isArray(source) && (source.includes("HAPT_DATASET") || source.includes("UCI_GPS_354"));
      return row.status === "PENDING" && (!userId || row.userId === userId) && !linked.has(row.id) && isDatasetEvent;
    })
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)) || a.id.localeCompare(b.id));
    const batch = ready.slice(0, 50);
    if (batch.length < (force ? 1 : 50)) return;
    const now = new Date().toISOString(); const operationId = crypto.randomUUID(); const operation: PendingOperation = { operationId, telemetryIds: batch.map((row) => row.id), ...(userId ? { userId } : {}), type: "SUBMIT_TELEMETRY", url: "/api/telemetry/batch", method: "POST", payload: { events: batch.map((row) => row.event) }, createdAt: now, updatedAt: now, retryCount: 0, state: "PENDING", idempotencyKey: crypto.randomUUID(), requestId: crypto.randomUUID() };
    await db.operations.add({ ...operation, id: operationId, status: "PENDING" }); queued = true;
  });
  if (queued) { notifyLocalChange(); requestSync(); }
  return queued;
}

export async function retryFailedOperation(operationId: string) {
  const db = getOfflineDatabase();
  await db.transaction("rw", [db.operations, db.telemetry, db.drafts, db.repairReports, db.missions], async () => {
    const operation = await db.operations.get(operationId) as (PendingOperation & { id: string }) | undefined;
    if (!operation || operation.state !== "FAILED") throw new Error("Failed operation was not found");
    await db.operations.put({ ...operation, id: operationId, state: "PENDING", status: "PENDING", retryCount: 0, nextAttemptAt: undefined, nextRetryAt: undefined, lastError: undefined, updatedAt: new Date().toISOString() });
    if (operation.type === "SUBMIT_TELEMETRY") for (const id of operation.telemetryIds ?? [operation.operationId]) { const sample = await db.telemetry.get(id); if (sample) await db.telemetry.put({ ...sample, state: "PENDING", status: "PENDING", retryCount: 0, lastError: undefined }); }
    if (operation.type === "CREATE_REPAIR_REPORT" && operation.draftId) {
      const draft = await db.drafts.get(operation.draftId) as Record<string, unknown> & { id: string; sync?: Record<string, unknown> } | undefined;
      if (draft) await db.drafts.put({ ...draft, sync: { ...draft.sync, state: "PENDING", retryCount: 0, lastError: undefined } });
      const report = await db.repairReports.get(operation.draftId);
      if (report) await db.repairReports.put({ ...report, syncStatus: "PENDING" });
    }
    if (operation.type === "UPDATE_REQUEST_STATUS" && operation.aggregateId) await db.missions.update(operation.aggregateId, { localSyncState: "PENDING" });
  });
  notifyLocalChange();
}

export async function getLocalCounts(): Promise<LocalCounts> {
  const operations = await getAll<PendingOperation & { id: string; status?: string }>("operations");
  return operations.reduce<LocalCounts>((counts, operation) => { const state = operation.state ?? operation.status; if (state && state in counts) counts[state as keyof LocalCounts]++; return counts; }, { PENDING: 0, SYNCING: 0, SYNCED: 0, FAILED: 0, CONFLICT: 0 });
}

/** Remove only acknowledged telemetry older than the retention window; queued/failed events are never touched. */
export async function cleanupSyncedTelemetry(retentionDays = 30): Promise<number> {
  if (!Number.isInteger(retentionDays) || retentionDays < 1) throw new RangeError("Telemetry retention must be at least one day");
  const db = getOfflineDatabase(); const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  return db.transaction("rw", db.telemetry, async () => {
    const old = await db.telemetry.where("status").equals("SYNCED").filter((record) => Date.parse(record.createdAt) < cutoff).primaryKeys();
    await db.telemetry.bulkDelete(old);
    if (old.length) notifyLocalChange();
    return old.length;
  });
}

/** Atomic claim protects the queue across concurrent tabs. */
export async function claimOperation(id: string): Promise<PendingOperation | undefined> {
  const db = getOfflineDatabase();
  return db.transaction("rw", [db.operations, db.missions, db.drafts, db.repairReports], async () => {
    const value = await db.operations.get(id) as (PendingOperation & { id: string }) | undefined;
    if (value && value.state === "PENDING" && (!value.nextAttemptAt || value.nextAttemptAt <= Date.now())) {
      const claimed = { ...value, state: "SYNCING" as const, status: "SYNCING" as const, syncLeaseUntil: Date.now() + 30_000, updatedAt: new Date().toISOString() };
      await db.operations.put(claimed);
      if (value.type === "UPDATE_REQUEST_STATUS" && value.aggregateId) await db.missions.update(value.aggregateId, { localSyncState: "SYNCING" });
      if (value.type === "CREATE_REPAIR_REPORT" && value.draftId) {
        const draft = await db.drafts.get(value.draftId) as Record<string, unknown> & { id: string; sync?: Record<string, unknown> } | undefined;
        if (draft) await db.drafts.put({ ...draft, sync: { ...draft.sync, state: "SYNCING" } });
      }
      notifyLocalChange(); return claimed;
    }
    return undefined;
  });
}

export async function recoverInterruptedOperations() {
  const db = getOfflineDatabase(); const operations = await db.operations.toArray() as Array<PendingOperation & { id: string }>;
  await db.transaction("rw", [db.operations, db.missions, db.drafts, db.repairReports], async () => {
    for (const operation of operations) if (operation.state === "SYNCING" && (!operation.syncLeaseUntil || operation.syncLeaseUntil <= Date.now())) {
      await db.operations.put({ ...operation, id: operation.operationId, state: "PENDING", status: "PENDING", syncLeaseUntil: undefined, lastError: "Recovered after application restart", updatedAt: new Date().toISOString() });
      if (operation.type === "UPDATE_REQUEST_STATUS" && operation.aggregateId) await db.missions.update(operation.aggregateId, { localSyncState: "PENDING" });
      if (operation.type === "CREATE_REPAIR_REPORT" && operation.draftId) {
        const draft = await db.drafts.get(operation.draftId) as Record<string, unknown> & { id: string; sync?: Record<string, unknown> } | undefined;
        if (draft) await db.drafts.put({ ...draft, sync: { ...draft.sync, state: "PENDING" } });
        const report = await db.repairReports.get(operation.draftId);
        if (report) await db.repairReports.put({ ...report, syncStatus: "PENDING" });
      }
    }
  });
  notifyLocalChange();
}

export async function saveMission(mission: LocalMission) {
  try { await getOfflineDatabase().missions.put(mission); notifyLocalChange(); } catch (error) { quotaMessage(error); }
}
export async function updateMissionStatusLocally(id: string, status: string): Promise<PendingOperation> {
  const db = getOfflineDatabase(); const now = new Date().toISOString();
  return db.transaction("rw", db.missions, db.operations, db.metadata, async () => {
    const userId = await activeUserId();
    const mission = await db.missions.get(id);
    if (!mission) throw new Error("مأموریت در حافظه محلی موجود نیست؛ در حالت آنلاین فهرست را تازه‌سازی کنید.");
    if (userId && mission.userId !== userId) throw new Error("این مأموریت متعلق به نشست کاربری فعلی نیست.");
    const queued = await db.operations.where("aggregateId").equals(id).toArray();
    if (queued.some((operation) => operation.type === "UPDATE_REQUEST_STATUS" && (operation.state === "FAILED" || operation.state === "CONFLICT"))) throw new Error("ابتدا عملیات ناموفق یا تعارض قبلی این مأموریت را حل کنید.");
    const currentStatus = mission.localStatus ?? mission.status;
    const allowed = (currentStatus === "ASSIGNED" && status === "IN_PROGRESS") || (currentStatus === "IN_PROGRESS" && status === "RESOLVED");
    if (!allowed) throw new Error("این تغییر وضعیت برای مأموریت مجاز نیست.");
    const operationId = crypto.randomUUID();
    const pendingVersions = queued.filter((operation) => operation.type === "UPDATE_REQUEST_STATUS" && (operation.state === "PENDING" || operation.state === "SYNCING")).length;
    const baseVersion = mission.version + pendingVersions;
    const payload = { status, baseVersion };
    const operation: PendingOperationRecord & PendingOperation = { id: operationId, operationId, ...(userId ? { userId } : {}), type: "UPDATE_REQUEST_STATUS", aggregateType: "maintenanceRequest", aggregateId: id, url: `/api/requests/${encodeURIComponent(id)}/status`, method: "PATCH", payload, baseVersion, idempotencyKey: crypto.randomUUID(), requestId: crypto.randomUUID(), state: "PENDING", status: "PENDING", retryCount: 0, createdAt: now, updatedAt: now };
    await db.missions.put({ ...mission, userId: userId ?? mission.userId, localStatus: status, localUpdatedAt: now, localSyncState: "PENDING" });
    await db.operations.put(operation);
    notifyLocalChange();
    requestSync();
    return operation;
  });
}

export async function updateAvailabilityLocally(technicianId: string, isAvailable: boolean): Promise<PendingOperation> {
  const db = getOfflineDatabase(); const userId = await activeUserId(); const now = new Date().toISOString();
  if (!userId) throw new Error("نشست تکنسین برای ذخیره این تغییر در دسترس نیست.");
  const operation = await db.transaction("rw", db.operations, db.metadata, async () => {
    const existing = await db.operations.toCollection().filter((item) => item.userId === userId && item.type === "UPDATE_TECHNICIAN_AVAILABILITY" && item.aggregateId === technicianId && (item.state === "PENDING" || item.state === "SYNCING") && (item.payload as { isAvailable?: boolean }).isAvailable === isAvailable).first() as (PendingOperation & { id: string }) | undefined;
    if (existing) return existing;
    const operationId = crypto.randomUUID();
    const queued: PendingOperation = { operationId, userId, type: "UPDATE_TECHNICIAN_AVAILABILITY", aggregateType: "technician", aggregateId: technicianId, url: `/api/technicians/${encodeURIComponent(technicianId)}/availability`, method: "PATCH", payload: { isAvailable }, createdAt: now, updatedAt: now, retryCount: 0, state: "PENDING", idempotencyKey: crypto.randomUUID(), requestId: crypto.randomUUID() };
    await db.metadata.put({ id: `technician-profile:${userId}`, technicianId, isAvailable, updatedAt: now });
    await db.operations.put({ ...queued, id: operationId, status: "PENDING" });
    return queued;
  });
  notifyLocalChange(); requestSync(); return operation;
}
