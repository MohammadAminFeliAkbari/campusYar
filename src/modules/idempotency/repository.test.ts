import { beforeEach, describe, expect, it, vi } from "vitest";
import { createIdempotentRepairReport } from "@/modules/reports/repository";

const mock = vi.hoisted(() => {
  const state: { reports: Array<Record<string, unknown>>; records: Map<string, Record<string, unknown>>; tail: Promise<void> } = { reports: [], records: new Map(), tail: Promise.resolve() };
  const tx = {
    $queryRaw: async () => [],
    idempotencyRecord: {
      findUnique: async ({ where }: { where: { key: string } }) => state.records.get(where.key) ?? null,
      delete: async ({ where }: { where: { key: string } }) => { state.records.delete(where.key); },
      create: async ({ data }: { data: Record<string, unknown> }) => { state.records.set(String(data.key), data); return data; },
    },
    repairReport: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const report = { ...data, id: "report-" + (state.reports.length + 1), createdAt: new Date("2026-01-01T00:00:00Z"), updatedAt: new Date("2026-01-01T00:00:00Z") };
        state.reports.push(report); return report;
      },
    },
  };
  const prisma = {
    $transaction: async <T>(callback: (transaction: typeof tx) => Promise<T>): Promise<T> => {
      const previous = state.tail; let release!: () => void; state.tail = new Promise<void>((resolve) => { release = resolve; }); await previous;
      try { return await callback(tx); } finally { release(); }
    },
  };
  return { state, prisma };
});

vi.mock("@/lib/server/prisma", () => ({ prisma: mock.prisma }));

const operation = (key = "repair-op-1", summary = "Replaced the pump") => ({
  key, scope: "repair-report:req-1:tech-1", requestHash: "hash:" + summary, expiresAt: new Date(Date.now() + 60_000),
  maintenanceRequestId: "req-1", authorId: "tech-1", summary, partsUsed: ["seal"],
});

describe("transactional repair report idempotency", () => {
  beforeEach(() => { mock.state.reports.length = 0; mock.state.records.clear(); mock.state.tail = Promise.resolve(); });

  it("returns the original result after a deterministic lost response and creates one report", async () => {
    const request = operation();
    const first = await createIdempotentRepairReport(request);
    // The server committed; simulate the client losing the HTTP response and retrying the same operation.
    expect(first.report).toMatchObject({ id: "report-1" });
    const retry = await createIdempotentRepairReport(request);
    expect(retry).toMatchObject({ replay: true, report: { id: "report-1" } });
    expect(mock.state.reports).toHaveLength(1);
    expect(mock.state.records.size).toBe(1);
  });

  it("serializes concurrent duplicates and returns one committed record", async () => {
    const request = operation();
    const results = await Promise.all([createIdempotentRepairReport(request), createIdempotentRepairReport(request)]);
    expect(results.map((result) => result.report?.id)).toEqual(["report-1", "report-1"]);
    expect(mock.state.reports).toHaveLength(1);
  });

  it("rejects a reused key with a different payload", async () => {
    await createIdempotentRepairReport(operation());
    await expect(createIdempotentRepairReport(operation("repair-op-1", "Different payload"))).resolves.toMatchObject({ conflict: true });
    expect(mock.state.reports).toHaveLength(1);
  });
});
