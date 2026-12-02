export type OperationState = "PENDING" | "SYNCING" | "SYNCED" | "FAILED" | "CONFLICT";
export type OperationType = "CREATE_REQUEST" | "CREATE_REPAIR_REPORT" | "UPDATE_REQUEST_STATUS" | "UPDATE_TECHNICIAN_AVAILABILITY" | "SUBMIT_TELEMETRY";
export type NetworkState = "ONLINE" | "OFFLINE" | "SERVER_UNAVAILABLE" | "AUTH_REQUIRED" | "RECONNECTING" | "SYNCHRONIZING";

export interface SyncMetadata { state: OperationState; syncedAt?: string; retryCount: number; lastError?: string; nextAttemptAt?: number }
export interface RepairDraft { id: string; maintenanceRequestId: string; summary: string; partsUsed: string[]; laborMinutes?: number; createdAt: string; updatedAt: string; sync: SyncMetadata }
export interface PendingOperation { operationId: string; userId?: string; type: OperationType; url: string; method: "POST" | "PATCH"; payload: unknown; createdAt: string; updatedAt?: string; aggregateType?: string; aggregateId?: string; status?: OperationState; baseVersion?: number | null; draftId?: string; telemetryIds?: string[]; idempotencyKey: string; requestId: string; retryCount: number; lastError?: string; nextAttemptAt?: number; nextRetryAt?: number; syncLeaseUntil?: number; state: OperationState }
export interface SyncConflict { id: string; userId?: string; operationId: string; aggregateId?: string; missionId?: string; localVersion: unknown; serverVersion: unknown; serverVersionNumber?: number; localBaseVersion?: number | null; conflictType?: string; reason: string; createdAt: string; resolution?: "USE_SERVER" | "RETRY_LOCAL"; localData?: unknown; serverData?: unknown; resolvedAt?: string | null }
export interface LocalCounts { PENDING: number; SYNCING: number; SYNCED: number; FAILED: number; CONFLICT: number }
