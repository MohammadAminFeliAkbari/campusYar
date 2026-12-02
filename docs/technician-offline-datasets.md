# Technician Client offline and dataset integration

## Applications and API contracts inspected

The technician UI is the separate Next.js app in `apps/technician-client` (development port 3001). The central API is served by the root Next.js app (development port 3000). The technician app calls the backend through its HTTP client with cookie credentials and the in-memory bearer token after login. The offline profile cache contains only the technician's display identity and role; it never stores credentials or access tokens.

The backend already provides:

- `PATCH /api/requests/{id}/status`, with `{ status, baseVersion }`; a stale version returns 409 and `error.details.latest` including the current version.
- `POST /api/requests/{id}/reports`, with an idempotency key and request ID; it returns the created report record.
- `POST /api/telemetry`, with one telemetry event.
- `POST /api/telemetry/batch`, with `{ events }`, limited to 1–100 events. Each batch idempotency key is expanded by the backend with the event index, so replaying the same unchanged batch with its original key is safe.

The telemetry schema requires numeric `accuracyM` and an ISO timestamp with an explicit timezone. Battery and temperature may be null. The GPS trajectory CSV has no accuracy column and its time strings have no timezone. Those records can be previewed, filtered, and replayed locally, but the client deliberately refuses to upload them instead of inventing fields. A live-device or documented dataset provenance contract is needed before those historical points can be accepted as API telemetry.

## Dataset inspection

The checked-in source directory has these supported files:

- `gps+trajectories/GPS Trajectory/go_track_trackspoints.csv`: CSV columns `id`, `latitude`, `longitude`, `track_id`, `time`; `time` values look like `2014-09-13 07:24:32`. The file has no GPS accuracy or timezone metadata. `go_track_tracks.csv` has `id`, `id_android`, `speed`, `time`, `distance`, `rating`, `rating_bus`, `rating_weather`, `car_or_bus`, and `linha`.
- `smartphone+based+recognition+of+human+activities+and+postural+transitions/RawData/acc_expXX_userYY.txt`: whitespace-separated X/Y/Z linear acceleration samples. The included README documents 50 Hz and units of g; the raw sample files contain no wall-clock timestamp.
- `RawData/labels.txt`: experiment ID, user ID, activity ID, first sample, last sample. `activity_labels.txt` defines 12 activities: walking variants, sitting/standing/laying, and six posture transitions. The client includes labels only for the matching experiment, user, and sample number. Estimated labels and source labels remain separately displayed.

The original dataset files are read-only to the integration. No raw files are copied to IndexedDB or uploaded. The server endpoints return at most 500 validated rows per request. `DATASET_ROOT` configures the directory on the Technician Next.js server; deployments must mount the directory there. Missing data returns a configuration error, not sample fallback data.

## Storage, synchronization, and cache policy

Dexie opens the existing `campusyar-technician` database. Version 2 upgrades its existing stores in place; version 3 copies legacy operations, telemetry, conflicts, and replay metadata into canonical `pendingOperations`, `telemetryQueue`, `syncConflicts`, and `datasetSessions` stores while keeping legacy stores intact. No pending item is removed during upgrade. A transaction writes each local mission status and operation together, each repair report/draft and operation together, and each telemetry batch and queue operation together.

The Sync Engine orders work by creation time, claims queue items atomically across tabs, persists stable idempotency keys, backs off retryable failures, observes `Retry-After`, pauses the queue on 401, and retains permanent failures and conflicts for review. A user-approved rebase creates a new operation with a new idempotency key; keeping the server record resolves the local overlay from the server's 409 record. Synced telemetry older than 30 days is eligible for cleanup; pending, failed, and conflicted telemetry is never cleaned automatically.

The service worker caches same-origin application navigations and static assets only when cache headers permit it. API paths are network-only. Its cache version cleanup does not touch IndexedDB.
