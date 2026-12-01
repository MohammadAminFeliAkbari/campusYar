export type OperationState = "PENDING" | "SYNCING" | "SYNCED" | "FAILED" | "CONFLICT";
export type OperationType = "CREATE_REQUEST" | "CREATE_REPAIR_REPORT" | "UPDATE_REQUEST_STATUS" | "SUBMIT_TELEMETRY";
export type NetworkState = "ONLINE" | "OFFLINE" | "RECONNECTING" | "SYNCHRONIZING";

export interface SyncMetadata { state: OperationState; syncedAt?: string; retryCount: number; lastError?: string; nextAttemptAt?: number }
export interface RepairDraft { id: string; maintenanceRequestId: string; summary: string; partsUsed: string[]; laborMinutes?: number; createdAt: string; updatedAt: string; sync: SyncMetadata }
export interface PendingOperation { operationId: string; type: OperationType; url: string; method: "POST" | "PATCH"; payload: unknown; createdAt: string; baseVersion?: number; draftId?: string; idempotencyKey: string; requestId: string; retryCount: number; lastError?: string; nextAttemptAt?: number; syncLeaseUntil?: number; state: OperationState }
export interface SyncConflict { id: string; operationId: string; localVersion: unknown; serverVersion: unknown; serverVersionNumber?: number; reason: string; createdAt: string; resolution?: "USE_SERVER" | "RETRY_LOCAL" }
export interface LocalCounts { PENDING: number; SYNCING: number; SYNCED: number; FAILED: number; CONFLICT: number }
