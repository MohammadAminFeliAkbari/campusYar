import Dexie, { type Table } from "dexie";
import type { DatasetSessionRecord, LocalMission, MetadataRecord, OfflineTables, PendingOperationRecord, RepairReportRecord, SyncConflictRecord, TelemetryQueueRecord, UserProfileRecord } from "./schema";

export class TechnicianOfflineDatabase extends Dexie implements OfflineTables {
  missions!: Table<LocalMission, string>;
  operations!: Table<PendingOperationRecord, string>;
  telemetry!: Table<TelemetryQueueRecord, string>;
  drafts!: Table<Record<string, unknown> & { id: string }, string>;
  repairReports!: Table<RepairReportRecord, string>;
  conflicts!: Table<SyncConflictRecord, string>;
  replay!: Table<DatasetSessionRecord, string>;
  metadata!: Table<MetadataRecord, string>;
  userProfile!: Table<UserProfileRecord, string>;

  constructor() {
    super("campusyar-technician");
    // v1 was the original native IndexedDB implementation. Dexie upgrades it in place.
    this.version(1).stores({
      drafts: "id",
      operations: "id, createdAt, state",
      telemetry: "id, createdAt",
      conflicts: "id",
      metadata: "id",
      replay: "id",
    });
    this.version(2).stores({
      missions: "id, status, updatedAt, lastSyncedAt",
      drafts: "id, updatedAt, maintenanceRequestId",
      operations: "id, createdAt, state, status, aggregateId, type, nextAttemptAt, nextRetryAt",
      telemetry: "id, createdAt, state, status, recordedAt",
      repairReports: "id, maintenanceRequestId, createdAt, syncStatus",
      conflicts: "id, operationId, aggregateId, createdAt, resolvedAt",
      metadata: "id",
      replay: "id, updatedAt",
    }).upgrade(async (tx) => {
      await tx.table("operations").toCollection().modify((value: Record<string, unknown>) => {
        value.status ??= value.state ?? "PENDING";
        value.updatedAt ??= value.createdAt;
      });
      await tx.table("telemetry").toCollection().modify((value: Record<string, unknown>) => { value.status ??= value.state ?? "PENDING"; });
    });
    this.version(3).stores({
      // Keep legacy stores intact. Existing installations are copied into canonical named stores.
      drafts: "id, updatedAt, maintenanceRequestId",
      operations: "id, createdAt, state, status, aggregateId, type, nextAttemptAt, nextRetryAt",
      telemetry: "id, createdAt, state, status, recordedAt",
      conflicts: "id, operationId, aggregateId, createdAt, resolvedAt",
      metadata: "id",
      replay: "id, updatedAt",
      missions: "id, status, updatedAt, lastSyncedAt",
      repairReports: "id, maintenanceRequestId, createdAt, syncStatus",
      pendingOperations: "id, createdAt, state, status, aggregateId, type, nextAttemptAt, nextRetryAt",
      telemetryQueue: "id, createdAt, state, status, recordedAt",
      syncConflicts: "id, operationId, aggregateId, createdAt, resolvedAt",
      datasetSessions: "id, updatedAt",
    }).upgrade(async (tx) => {
      const operations = await tx.table("operations").toArray() as Array<Record<string, unknown>>;
      await tx.table("pendingOperations").bulkPut(operations.map((value) => ({ ...value, status: value.status ?? value.state ?? "PENDING", updatedAt: value.updatedAt ?? value.createdAt })));
      const telemetry = await tx.table("telemetry").toArray() as Array<Record<string, unknown>>;
      await tx.table("telemetryQueue").bulkPut(telemetry.map((value) => ({ ...value, status: value.status ?? value.state ?? "PENDING" })));
      const conflicts = await tx.table("conflicts").toArray();
      await tx.table("syncConflicts").bulkPut(conflicts);
      const sessions = await tx.table("replay").toArray();
      await tx.table("datasetSessions").bulkPut(sessions);
    });
    this.version(4).stores({
      drafts: "id, updatedAt, maintenanceRequestId, userId",
      operations: "id, createdAt, state, status, aggregateId, type, nextAttemptAt, nextRetryAt, userId",
      telemetry: "id, createdAt, state, status, recordedAt, userId",
      conflicts: "id, operationId, aggregateId, createdAt, resolvedAt, userId",
      metadata: "id",
      replay: "id, updatedAt",
      missions: "id, status, updatedAt, lastSyncedAt, userId",
      repairReports: "id, maintenanceRequestId, createdAt, syncStatus, userId",
      pendingOperations: "id, createdAt, state, status, aggregateId, type, nextAttemptAt, nextRetryAt, userId",
      telemetryQueue: "id, createdAt, state, status, recordedAt, userId",
      syncConflicts: "id, operationId, aggregateId, createdAt, resolvedAt, userId",
      datasetSessions: "id, updatedAt",
      userProfile: "id, userId, cachedAt",
    }).upgrade(async (tx) => {
      // Older records remain intact. They are attributed only when their original cached profile can prove ownership.
      const oldProfile = await tx.table("metadata").get("offline-profile") as { user?: { id?: string } } | undefined;
      const userId = oldProfile?.user?.id;
      await tx.table("metadata").put({ id: "schema-version", value: 4 });
      for (const store of ["operations", "pendingOperations"]) {
        await tx.table(store).toCollection().modify((record: Record<string, unknown>) => {
          record.operationId ??= record.id;
          record.idempotencyKey ??= record.operationId;
          record.requestId ??= record.operationId;
          record.updatedAt ??= record.createdAt;
          record.status ??= record.state ?? "PENDING";
        });
      }
      if (!userId) return;
      for (const store of ["missions", "drafts", "pendingOperations", "operations", "telemetryQueue", "telemetry", "repairReports", "syncConflicts", "conflicts"]) {
        await tx.table(store).toCollection().modify((record: Record<string, unknown>) => { record.userId ??= userId; });
      }
      await tx.table("metadata").put({ id: "active-user", value: userId });
      if (oldProfile?.user) await tx.table("userProfile").put({ id: userId, userId, ...oldProfile.user, cachedAt: new Date().toISOString() });
    });
    this.operations = this.table("pendingOperations");
    this.telemetry = this.table("telemetryQueue");
    this.conflicts = this.table("syncConflicts");
    this.replay = this.table("datasetSessions");
    this.userProfile = this.table("userProfile");
  }
}

let instance: TechnicianOfflineDatabase | undefined;
/** Lazily called from client code; importing the module never touches IndexedDB (SSR safe). */
export function getOfflineDatabase(): TechnicianOfflineDatabase {
  if (typeof indexedDB === "undefined") throw new Error("IndexedDB is unavailable in this environment");
  instance ??= new TechnicianOfflineDatabase();
  return instance;
}

export function isQuotaExceeded(error: unknown): boolean {
  return error instanceof DOMException && (error.name === "QuotaExceededError" || error.name === "NS_ERROR_DOM_QUOTA_REACHED");
}
