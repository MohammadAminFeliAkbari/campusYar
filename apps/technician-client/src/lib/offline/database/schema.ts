import type { Table } from "dexie";

export type SyncState = "PENDING" | "SYNCING" | "SYNCED" | "FAILED" | "CONFLICT";
export interface LocalMission {
  id: string; title: string; description: string; building: string; room: string | null;
  priority: string; status: string; version: number; requiredSkills: unknown[];
  assignedAt: string | null; updatedAt: string; lastSyncedAt: string | null;
  localStatus?: string; localUpdatedAt?: string; localSyncState?: SyncState; userId?: string;
}
export interface PendingOperationRecord {
  id: string; operationId?: string; userId?: string; type: string; aggregateType?: string; aggregateId?: string;
  payload: unknown; baseVersion?: number | null; idempotencyKey: string; requestId?: string;
  status?: SyncState; state?: SyncState; retryCount: number; nextRetryAt?: number; nextAttemptAt?: number;
  lastError?: string; createdAt: string; updatedAt?: string; url?: string; method?: "POST" | "PATCH";
  draftId?: string; syncLeaseUntil?: number; syncedAt?: string;
  telemetryIds?: string[];
}
export interface TelemetryQueueRecord { [key: string]: unknown; id: string; userId?: string; createdAt: string; event: unknown; status?: SyncState; state?: SyncState; retryCount?: number; recordedAt?: string | null }
export interface RepairReportRecord { id: string; userId?: string; maintenanceRequestId: string; summary: string; partsUsed: string[]; laborMinutes?: number; createdAt: string; syncStatus: SyncState; serverId: string | null }
export interface SyncConflictRecord { id: string; userId?: string; operationId: string; aggregateId?: string; localData?: unknown; serverData?: unknown; serverVersion?: number; localBaseVersion?: number | null; conflictType?: string; createdAt: string; resolvedAt?: string | null; resolution?: string; localVersion?: unknown; serverVersionNumber?: number; reason?: string }
export interface DatasetSessionRecord { id: string; gpsDatasetId: string | null; accelerometerDatasetId: string | null; playbackPosition: number; playbackSpeed: number; selectedStartTime: number | null; selectedEndTime: number | null; isPaused: boolean; createdAt: string; updatedAt: string }
export interface MetadataRecord { id: string; [key: string]: unknown }
export interface UserProfileRecord { id: string; userId: string; email: string; name: string; role: string; technicianId: string | null; cachedAt: string }

export interface OfflineTables {
  missions: Table<LocalMission, string>;
  operations: Table<PendingOperationRecord, string>;
  telemetry: Table<TelemetryQueueRecord, string>;
  drafts: Table<Record<string, unknown> & { id: string }, string>;
  repairReports: Table<RepairReportRecord, string>;
  conflicts: Table<SyncConflictRecord, string>;
  replay: Table<DatasetSessionRecord, string>;
  metadata: Table<MetadataRecord, string>;
  userProfile: Table<UserProfileRecord, string>;
}
