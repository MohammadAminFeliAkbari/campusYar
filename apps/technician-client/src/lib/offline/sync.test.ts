import "fake-indexeddb/auto";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { deleteOne, enqueueOperation, getAll, getLocalCounts, retryFailedOperation, saveRepairDraft } from "./storage";
import { getNetworkState, resolveConflict, setNetworkSimulation, subscribeNetworkState, synchronize } from "./sync";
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

beforeEach(async () => { vi.useRealTimers(); vi.unstubAllGlobals(); await resetDatabase(); await setNetworkSimulation({ mode: "NONE" }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("offline IndexedDB and synchronization", () => {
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
    await expect(synchronize(options)).resolves.toMatchObject({ retrying: 1, synced: 0 });
    expect(await getLocalCounts()).toMatchObject({ PENDING: 1 });
    await new Promise((resolve) => setTimeout(resolve, 1_100));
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

  it("preserves conflict versions and requires an explicit resolution", async () => {
    await enqueueOperation({ ...input("conflict", "2026-01-01T00:00:00.000Z", "UPDATE_REQUEST_STATUS"), method: "PATCH", url: "/api/requests/request-1/status", baseVersion: 3, payload: { status: "RESOLVED", baseVersion: 3 } });
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: { message: "Version conflict", details: { latest: { id: "request-1", version: 4, status: "IN_PROGRESS" } } } }, { status: 409 })));
    await expect(synchronize(options)).resolves.toMatchObject({ conflicts: 1 });
    expect(await getLocalCounts()).toMatchObject({ CONFLICT: 1 });
    await resolveConflict("conflict", "RETRY_LOCAL");
    const operation = (await getAll<PendingOperation & { id: string }>("operations"))[0]!;
    expect(operation).toMatchObject({ state: "PENDING", baseVersion: 4, payload: { status: "RESOLVED", baseVersion: 4 } });
  });

  it("uses request failures to report offline state", async () => {
    await enqueueOperation(input("offline", new Date().toISOString()));
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
    const observed: string[] = []; const unsubscribe = subscribeNetworkState((value) => observed.push(value));
    await synchronize(options); unsubscribe();
    expect(observed).toContain("OFFLINE");
    expect(getNetworkState()).toBe("OFFLINE");
  });
});
