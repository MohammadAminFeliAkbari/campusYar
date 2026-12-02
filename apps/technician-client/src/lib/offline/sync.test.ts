import "fake-indexeddb/auto";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { claimOperation, deleteOne, enqueueOperation, enqueueTelemetryBatch, flushDatasetTelemetry, getAll, getLocalCounts, getOne, persistDatasetTelemetry, putOne, retryFailedOperation, saveMission, saveRepairDraft, updateMissionStatusLocally, recoverInterruptedOperations } from "./storage";
import { getNetworkState, resolveConflict, setNetworkSimulation, subscribeNetworkState, synchronize } from "./sync";
import { endOfflineSession } from "./session";
import { cacheMissions } from "./repositories/mission.repository";
import type { PendingOperation, RepairDraft } from "./types";

const dbName = "campusyar-technician";
const options = { apiBase: "http://localhost:3000", getToken: () => "test-token", timeoutMs: 100 };
const input = (operationId: string, createdAt: string, type: PendingOperation["type"] = "CREATE_REPAIR_REPORT") => ({
  operationId, type, url: "/api/requests/request-1/reports", method: "POST" as const,
  payload: { maintenanceRequestId: "request-1", summary: operationId, partsUsed: [] },
  createdAt, idempotencyKey: "idem-" + operationId, requestId: "request-" + operationId,
});

async function resetDatabase() {
  await new Promise<void>((resolve, reject) => { const request = indexedDB.deleteDatabase(dbName); request.onsuccess = () => resolve(); request.onerror = () => reject(request.error); });
}

beforeEach(async () => { vi.useRealTimers(); vi.unstubAllGlobals(); await resetDatabase(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("offline IndexedDB and synchronization", () => {
  it("persists replay samples immediately, deduplicates stable IDs, and batches at 50", async () => {
    const makeEvent = (index: number) => ({ id: `dataset:gps:${index}`, source: ["UCI_GPS_354"], eventType: "sensor.dataset-replay", occurredAt: "2026-01-01T00:00:00.000Z", latitude: 1, longitude: 2, accuracyM: null, activityState: "UNCERTAIN", batteryLevel: null, temperatureC: null, payload: { isSimulated: true } });
    await persistDatasetTelemetry(makeEvent(0));
    expect(await getAll<Record<string, unknown> & { id: string; status: string }>("telemetry")).toMatchObject([{ id: "anonymous:dataset:gps:0", status: "PENDING" }]);
    expect(await getAll("operations")).toHaveLength(0);
    for (let index = 1; index < 50; index++) await persistDatasetTelemetry(makeEvent(index));
    expect(await getAll("operations")).toHaveLength(1);
    await persistDatasetTelemetry(makeEvent(0));
    expect(await getAll("telemetry")).toHaveLength(50);
    await flushDatasetTelemetry();
    expect(await getAll("operations")).toHaveLength(1);
    const operation = (await getAll<PendingOperation & { id: string }>("operations"))[0]!;
    expect(operation.telemetryIds).toHaveLength(50);
    expect(operation.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/i);
  });
  it("persists repair drafts and pending operations across database connections", async () => {
    const now = new Date().toISOString();
    const draft = await saveRepairDraft({ id: "draft-1", maintenanceRequestId: "req-1", summary: "Replace pump", partsUsed: ["seal"], laborMinutes: 20 });
    await enqueueOperation(input("operation-1", now));
    const recovered = (await getAll<RepairDraft>("drafts"))[0];
    expect(recovered).toMatchObject({ id: "draft-1", summary: "Replace pump", partsUsed: ["seal"], sync: { state: "PENDING" } });
    expect((await getAll<PendingOperation & { id: string }>("operations"))[0]).toMatchObject({ operationId: "operation-1", state: "PENDING", idempotencyKey: "idem-operation-1" });
    await saveRepairDraft({ ...draft, summary: "Updated repair details" });
    expect((await getAll<RepairDraft>("drafts"))[0]?.summary).toBe("Updated repair details");
    await deleteOne("drafts", "draft-1");
    expect(await getAll("drafts")).toHaveLength(0);
  });

  it("updates a local mission and adds its versioned status operation atomically", async () => {
    await saveMission({ id: "mission-1", title: "Pump", description: "Repair", building: "A", room: "2", priority: "HIGH", status: "ASSIGNED", version: 7, requiredSkills: [], assignedAt: null, updatedAt: "2026-01-01T00:00:00.000Z", lastSyncedAt: "2026-01-01T00:00:00.000Z" });
    const operation = await updateMissionStatusLocally("mission-1", "IN_PROGRESS");
    expect(await getOneForTest("missions", "mission-1")).toMatchObject({ status: "ASSIGNED", localStatus: "IN_PROGRESS", version: 7 });
    expect(operation).toMatchObject({ state: "PENDING", baseVersion: 7, payload: { status: "IN_PROGRESS", baseVersion: 7 } });
    expect(operation.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/i);
    expect(operation.idempotencyKey).not.toBe(operation.operationId);
    expect(await getAll<PendingOperation & { id: string }>("operations")).toHaveLength(1);
  });

  it("recovers interrupted syncing operations without changing their idempotency keys", async () => {
    const item = await enqueueOperation(input("interrupted", "2026-01-01T00:00:00.000Z"));
    await putOneForTest("operations", { ...item, id: item.operationId, state: "SYNCING", syncLeaseUntil: 0 });
    await recoverInterruptedOperations();
    expect((await getAll<PendingOperation & { id: string }>("operations"))[0]).toMatchObject({ state: "PENDING", idempotencyKey: "idem-interrupted" });
  });

  it("queues an adaptive telemetry batch atomically and sends one bounded HTTP request", async () => {
    await enqueueTelemetryBatch([
      { source: "dataset", eventType: "gps.location", occurredAt: "2026-01-01T00:00:00Z", latitude: 1, longitude: 2, accuracyM: 10, activityState: "UNCERTAIN", batteryLevel: null, temperatureC: null },
      { source: "dataset", eventType: "gps.location", occurredAt: "2026-01-01T00:00:01Z", latitude: 1.1, longitude: 2.1, accuracyM: 10, activityState: "UNCERTAIN", batteryLevel: null, temperatureC: null },
    ], { idempotencyKey: "stable-batch", requestId: "batch-request" });
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => { calls.push({ url: String(url), init }); const events = JSON.parse(String(init?.body)).events as unknown[]; return Response.json({ received: events.length, results: events.map((_, index) => ({ telemetry: { id: `server-${index}` } })) }, { status: 201 }); }));
    await expect(synchronize(options)).resolves.toMatchObject({ processed: 1, synced: 1 });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("http://localhost:3000/api/telemetry/batch");
    expect(JSON.parse(String(calls[0]?.init?.body)).events).toHaveLength(2);
    expect(new Headers(calls[0]?.init?.headers).get("Idempotency-Key")).toBe("stable-batch");
    expect(await getAll<Record<string, unknown> & { id: string; status: string }>("telemetry")).toHaveLength(2);
    expect((await getAll<Record<string, unknown> & { id: string; status: string }>("telemetry")).every((row) => row.status === "SYNCED")).toBe(true);
  });

  it("migrates the existing v1 database in place and retains locally queued data", async () => {
    const request = indexedDB.open(dbName, 1);
    const legacy = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onupgradeneeded = () => {
        const db = request.result;
        for (const name of ["drafts", "operations", "telemetry", "conflicts", "metadata", "replay"]) db.createObjectStore(name, { keyPath: "id" });
        const operations = request.transaction!.objectStore("operations"); operations.createIndex("createdAt", "createdAt"); operations.createIndex("state", "state");
        request.transaction!.objectStore("telemetry").createIndex("createdAt", "createdAt");
      };
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = legacy.transaction(["drafts", "operations"], "readwrite");
      tx.objectStore("drafts").put({ id: "old-draft", maintenanceRequestId: "r1", summary: "kept", partsUsed: [], createdAt: "2026-01-01", updatedAt: "2026-01-01", sync: { state: "PENDING", retryCount: 0 } });
      tx.objectStore("operations").put({ id: "old-operation", operationId: "old-operation", type: "CREATE_REPAIR_REPORT", url: "/api/requests/r1/reports", method: "POST", payload: {}, createdAt: "2026-01-01", idempotencyKey: "stable-old-key", requestId: "r1", retryCount: 0, state: "PENDING" });
      tx.oncomplete = () => resolve(); tx.onerror = tx.onabort = () => reject(tx.error);
    });
    legacy.close();
    expect(await getOneForTest("missions", "not-there")).toBeUndefined();
    expect((await getAll<RepairDraft>("drafts"))[0]?.summary).toBe("kept");
    expect((await getAll<PendingOperation & { id: string }>("operations"))[0]).toMatchObject({ idempotencyKey: "stable-old-key", state: "PENDING", status: "PENDING" });
  });

  it("synchronizes chronologically, preserves headers, and retains synced history", async () => {
    await enqueueOperation(input("later", "2026-01-02T00:00:00.000Z"));
    await enqueueOperation(input("earlier", "2026-01-01T00:00:00.000Z"));
    const calls: Array<{ url: RequestInfo | URL; init?: RequestInit }> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => { calls.push({ url, init }); return Response.json({ report: { id: String(calls.length) } }, { status: 201 }); }));
    await expect(synchronize(options)).resolves.toMatchObject({ processed: 2, synced: 2 });
    expect(calls.map((call) => JSON.parse(String(call.init?.body)).summary)).toEqual(["earlier", "later"]);
    expect(calls[0]?.init?.headers).toMatchObject({ Authorization: "Bearer test-token", "Idempotency-Key": "idem-earlier", "X-Request-ID": "request-earlier" });
    expect(await getLocalCounts()).toMatchObject({ SYNCED: 2, PENDING: 0 });
    expect(await getAll("operations")).toHaveLength(2);
  });

  it("coalesces simultaneous sync triggers", async () => {
    await enqueueOperation(input("once", new Date().toISOString()));
    let finish!: (response: Response) => void;
    let requestStarted!: () => void;
    const started = new Promise<void>((resolve) => { requestStarted = resolve; });
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => { finish = resolve; requestStarted(); })));
    const first = synchronize(options);
    const second = synchronize(options);
    expect(second).toBe(first);
    await started;
    finish(Response.json({ ok: true }));
    await expect(first).resolves.toMatchObject({ synced: 1 });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("performs a real lost-response retry with the same key and creates one report", async () => {
    await enqueueOperation(input("lost", "2026-01-01T00:00:00.000Z"));
    await setNetworkSimulation({ mode: "LOST_RESPONSE_AFTER_COMMIT" });
    const committed = new Map<string, unknown>(); let createCount = 0;
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers); const key = headers.get("Idempotency-Key")!; let report = committed.get(key);
      if (!report) { report = { id: "report-1", ...JSON.parse(String(init?.body)) }; committed.set(key, report); createCount++; }
      return Response.json(report, { status: 201 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const retryOptions = { ...options, retryBaseMs: 10, retryMaxMs: 20 };
    await expect(synchronize(retryOptions)).resolves.toMatchObject({ retrying: 1, synced: 0 });
    expect(await getLocalCounts()).toMatchObject({ PENDING: 1 });
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get("Idempotency-Key")).toBe(new Headers(fetchMock.mock.calls[1]?.[1]?.headers).get("Idempotency-Key"));
    expect(createCount).toBe(1);
    expect(committed.size).toBe(1);
    expect(await getLocalCounts()).toMatchObject({ SYNCED: 1 });
  });

  it("bounds retries and stops automatic retries for permanent authorization errors", async () => {
    const fastOptions = { ...options, retryBaseMs: 1, retryMaxMs: 4, maxRetries: 5 };
    await enqueueOperation(input("unavailable", "2026-01-01T00:00:00.000Z"));
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: { message: "Unavailable" } }, { status: 503 })));
    await synchronize(fastOptions);
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(fetch).toHaveBeenCalledTimes(5);
    expect((await getAll<PendingOperation & { id: string }>("operations"))[0]).toMatchObject({ state: "FAILED", retryCount: 5 });
    await retryFailedOperation("unavailable");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: { message: "Forbidden" } }, { status: 403 })));
    await synchronize(fastOptions); await synchronize(fastOptions);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(await getLocalCounts()).toMatchObject({ FAILED: 1 });
  });

  it("honors the backend Retry-After value for HTTP 429", async () => {
    await enqueueOperation(input("rate-limited", "2026-01-01T00:00:00.000Z"));
    const scheduled: number[] = []; const nativeSetTimeout = globalThis.setTimeout;
    vi.spyOn(globalThis, "setTimeout").mockImplementation((handler, delay, ...args) => { if (delay === 4_000) { scheduled.push(delay); return 0 as unknown as ReturnType<typeof setTimeout>; } return nativeSetTimeout(handler, delay, ...args); });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { message: "Slow down" } }), { status: 429, headers: { "Content-Type": "application/json", "Retry-After": "4" } })));
    const now = Date.now();
    await synchronize(options);
    const operation = (await getAll<PendingOperation & { id: string }>("operations"))[0]!;
    expect(operation.nextAttemptAt).toBeGreaterThanOrEqual(now + 4_000);
    expect(operation.idempotencyKey).toBe("idem-rate-limited");
    expect(scheduled).toEqual([4_000]);
  });

  it("preserves conflict versions and requires an explicit resolution", async () => {
    await enqueueOperation({ ...input("conflict", "2026-01-01T00:00:00.000Z", "UPDATE_REQUEST_STATUS"), method: "PATCH", url: "/api/requests/request-1/status", baseVersion: 3, payload: { status: "RESOLVED", baseVersion: 3 } });
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: { message: "Version conflict", details: { latest: { id: "request-1", version: 4, status: "IN_PROGRESS" } } } }, { status: 409 })));
    await expect(synchronize(options)).resolves.toMatchObject({ conflicts: 1 });
    expect(await getLocalCounts()).toMatchObject({ CONFLICT: 1 });
    await resolveConflict("conflict", "RETRY_LOCAL");
    const operations = await getAll<PendingOperation & { id: string }>("operations");
    const operation = operations.find((item) => item.state === "PENDING")!;
    expect(operation).toMatchObject({ state: "PENDING", baseVersion: 4, payload: { status: "RESOLVED", baseVersion: 4 } });
    expect(operation.idempotencyKey).not.toBe("idem-conflict");
    expect(operations.find((item) => item.id === "conflict")?.state).toBe("FAILED");
  });

  it("uses request failures to report offline state", async () => {
    await enqueueOperation(input("offline", new Date().toISOString()));
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
    const observed: string[] = []; const unsubscribe = subscribeNetworkState((value) => observed.push(value));
    await synchronize(options); unsubscribe();
    expect(observed).toContain("SERVER_UNAVAILABLE");
    expect(getNetworkState()).toBe("SERVER_UNAVAILABLE");
  });

  it("keeps per-event telemetry pending unless the server explicitly returns its persisted ID", async () => {
    const batch = await enqueueTelemetryBatch([
      { source: "dataset", eventType: "gps.location", occurredAt: "2026-01-01T00:00:00Z", latitude: 1, longitude: 2, accuracyM: null, activityState: "UNCERTAIN", batteryLevel: null, temperatureC: null },
      { source: "dataset", eventType: "gps.location", occurredAt: "2026-01-01T00:00:01Z", latitude: 2, longitude: 3, accuracyM: null, activityState: "UNCERTAIN", batteryLevel: null, temperatureC: null },
    ], { idempotencyKey: "partial-batch", requestId: "partial-request" });
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ received: 2, results: [{ telemetry: { id: "accepted-1" } }, {}] }, { status: 201 })));
    await expect(synchronize(options)).resolves.toMatchObject({ synced: 0, retrying: 1 });
    const rows = await getAll<Record<string, unknown> & { id: string; status: string }>("telemetry");
    expect(rows.find((row) => row.id === batch.telemetryIds?.[0])).toMatchObject({ status: "SYNCED" });
    expect(rows.find((row) => row.id === batch.telemetryIds?.[1])).toMatchObject({ status: "PENDING" });
  });

  it("keeps telemetry delivery independent when a mission operation endpoint is unavailable", async () => {
    await enqueueOperation(input("mission-api-down", "2026-01-01T00:00:00.000Z"));
    const batch = await enqueueTelemetryBatch([{ source: "dataset", occurredAt: "2026-01-01T00:00:00Z", latitude: 1, longitude: 2, accuracyM: 4, activityState: "UNCERTAIN" }], { idempotencyKey: "independent-telemetry", requestId: "independent-request" });
    vi.stubGlobal("fetch", vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => String(url).endsWith("/telemetry/batch")
      ? Response.json({ received: 1, results: [{ telemetry: { id: "stored-telemetry" } }] }, { status: 201 })
      : Response.json({ error: { message: "Mission API unavailable" } }, { status: 503 })));
    await expect(synchronize({ ...options, maxRetries: 1 })).resolves.toMatchObject({ processed: 2, synced: 1, failed: 1 });
    expect(await getOne<Record<string, unknown> & { id: string; status: string }>("telemetry", batch.telemetryIds![0]!)).toMatchObject({ status: "SYNCED" });
    expect(await getOne<PendingOperation & { id: string }>("operations", "mission-api-down")).toMatchObject({ state: "FAILED" });
  });

  it("pauses on 401 without dropping data or rotating its idempotency key", async () => {
    const operation = await enqueueOperation(input("auth-pause", new Date().toISOString()));
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: { message: "Login required" } }, { status: 401 })));
    await expect(synchronize(options)).resolves.toMatchObject({ retrying: 1 });
    expect(await getOne<PendingOperation & { id: string }>("operations", operation.operationId)).toMatchObject({ state: "PENDING", idempotencyKey: operation.idempotencyKey });
    expect(getNetworkState()).toBe("AUTH_REQUIRED");
  });

  it("atomically claims an operation only once across competing sync workers", async () => {
    const operation = await enqueueOperation(input("single-claim", new Date().toISOString()));
    const claims = await Promise.all([claimOperation(operation.operationId), claimOperation(operation.operationId)]);
    expect(claims.filter(Boolean)).toHaveLength(1);
  });

  it("retains pending data after logout and hides it from a different active user", async () => {
    const db = (await import("./database/offline-db")).getOfflineDatabase();
    await db.metadata.put({ id: "active-user", value: "user-a" });
    await enqueueOperation(input("owned-operation", new Date().toISOString()));
    expect(await getAll("operations")).toHaveLength(1);
    await endOfflineSession();
    expect(await db.operations.count()).toBe(1);
    await db.metadata.put({ id: "active-user", value: "user-b" });
    expect(await getAll("operations")).toHaveLength(0);
  });

  it("refreshes the server mission version without overwriting an optimistic local status", async () => {
    const db = (await import("./database/offline-db")).getOfflineDatabase();
    await db.metadata.put({ id: "active-user", value: "tech-user" });
    const mission = { id: "mission-refresh", title: "Pump", description: "Repair", building: "A", room: "2", priority: "HIGH" as const, status: "ASSIGNED" as const, version: 7, requiredSkills: [], technicianId: "tech-1", latitude: null, longitude: null, createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", resolvedAt: null };
    await cacheMissions([mission]);
    await updateMissionStatusLocally(mission.id, "IN_PROGRESS");
    const refreshed = await cacheMissions([{ ...mission, status: "ASSIGNED", version: 8, updatedAt: "2026-01-02T00:00:00Z" }]);
    expect(refreshed[0]).toMatchObject({ status: "IN_PROGRESS", version: 8 });
  });
});

async function getOneForTest(store: "missions", id: string) { return getOne<Record<string, unknown>>(store, id); }
async function putOneForTest(store: "operations", value: PendingOperation & { id: string }) { return putOne(store, value); }
