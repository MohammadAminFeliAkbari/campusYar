# Technician offline-first architecture

## Boundary and current project

The Technician UI is the independent Next.js 16.4.6 App Router application in `apps/technician-client`. It uses strict TypeScript, React Query, a browser HTTP client, and Dexie 4 over IndexedDB. The separate Next.js server application exposes JSON routes under `/api`; the Technician app has no PostgreSQL or Prisma access. The existing `/sw.js` caches the application shell and static assets, skips API responses, and serves `/offline.html` when a document cannot be fetched.

```mermaid
flowchart LR
  UI[Technician App Router UI] --> S[Local operation and repository services]
  S --> DB[(Dexie / IndexedDB)]
  DB --> E[Sync engine]
  E -->|HTTP JSON + cookies / bearer| API[Independent server API]
  API --> PG[(Server PostgreSQL)]
  DS[Technician host dataset files] --> DR[Dataset reader and replay processor]
  DR -->|processed GPS telemetry| DB
  SW[Service Worker: shell and static assets] -. offline navigation .-> UI
```

## Dexie schema and migration

The database is `campusyar-technician`. Dexie schema versions 1–3 are retained and version 4 adds the `userProfile` table and user ownership indexes for mission, operation, telemetry, report, draft, and conflict records. Migration preserves existing rows, copies the previous `offline-profile` to `userProfile`, and attributes old rows only when that stored profile contains a user ID. No store is deleted. Replay stores metadata only; dataset chunks continue to be read from the Technician host and are not copied into IndexedDB.

Canonical stores:

- `userProfile`: cached technician identity fields only; no password or access token.
- `missions`: server mission snapshot, version, sync timestamp, and optimistic `localStatus` fields.
- `pendingOperations`: stable operation UUID, stable idempotency key, user ID, request, base version, state, retry count, and lease.
- `telemetryQueue`: processed event, source, original recorded time, nullable accuracy, activity, nullable battery/temperature, unique local event ID, status, and retry details.
- `repairReports`: local report snapshot and server ID after confirmation. Editable drafts remain in the legacy `drafts` store for compatibility.
- `syncConflicts`: the local payload and server payload/version, reason, and explicit resolution state.
- `metadata`: last sync, last mission download, active user pointer, and technician availability cache.
- `datasetSessions`: selected data-set IDs and replay state only.

Data reads use the active cached user ID. New user data is tagged at local write time. Explicit logout clears the active profile pointer but retains all user-owned rows and pending operations. A later sign-in switches the pointer, preventing the previous account's cache from appearing in the new session.

## Operation lifecycle

Every mutation in the Technician UI first commits a local transaction. Mission status changes atomically save an optimistic mission status and an operation carrying the mission's `baseVersion`; report submission atomically stores the report/draft and its operation; technician availability is also queued before its API call. Only after the transaction succeeds does a sync trigger fire. The returned server response, rather than request initiation, is required to mark a mutation `SYNCED`.

Operations are sorted by `(createdAt, operationId)`. Mission operations are sent one at a time; a failed, not-yet-due, or conflicting operation blocks later work for that mission. A 409 saves both versions and requires the technician to choose the server value or explicitly rebase the local change. Rebase creates a new operation with a new UUID and idempotency key; retrying the original operation never changes its key. A browser restart recovers expired `SYNCING` leases to `PENDING`.

## Telemetry lifecycle

Dataset readers retain the host-side dataset files and load bounded chunks. Replay processing immediately persists each processed GPS point or HAPT sliding-window activity event in Dexie; up to 50 eligible persisted events are bundled into each outgoing operation. Partial batches flush at replay stop/completion and before sync. Event IDs are stable for a source point or HAPT window; each batch operation's idempotency key is created once and reused on retry. The API response has per-event results; only rows with an explicit returned telemetry ID become `SYNCED`. Other rows remain available with their error/status. GPS accuracy remains `null` when the recording has none. HAPT has no GPS or original wall-clock timestamp. Combined replay is explicitly simulated; source timestamps/sample indices stay distinct. Battery and temperature remain null because neither source provides them. See [dataset sensor integration](dataset-sensor-integration.md) for source schemas, field mappings, parser behavior, and backend limitations.

## Triggers, locking, and retries

The engine runs after application startup/authentication, after a locally queued operation, on `online`, on window focus, and from the manual **همگام‌سازی** action. Triggers coalesce within a tab. Web Locks coordinate tabs when supported; the Dexie transaction that claims each operation is the fallback cross-tab guard. Abandoned claims expire after 30 seconds. There is no polling loop. Browser `navigator.onLine` is only a hint; fetch outcomes distinguish offline, server unavailable, and authentication required.

Network failures, timeouts, 429, and 5xx are retried with exponential backoff and jitter; `Retry-After` takes precedence for 429. Validation failures are preserved as `FAILED`. A 401 pauses the operation and invokes the existing unauthorized-session flow; no local queue is removed. A 409 records a conflict and pauses subsequent operations for that aggregate. Failed, pending, and synchronized telemetry rows are retained; logout never deletes queued data.

## Authentication and service worker

The established API client uses `credentials: include` and can attach its in-memory Bearer token. Tokens are not written to Dexie or Cache Storage. The cached user profile contains only ID, email, name, role, and technician ID. No password is persisted. The service worker caches only same-origin static assets and non-private HTML documents, never API responses; background sync is not assumed. The Sync Engine runs in the open application.

## Backend API contracts

The following routes are present in this repository and are called over HTTP/JSON:

| Route | Current contract used by Technician |
| --- | --- |
| `GET /api/auth/me` | Authenticated `{ user }`; used to cache the minimal profile. |
| `GET /api/requests?page=N&pageSize=100&sortBy=updatedAt&sortOrder=desc` | Authenticated paged list; server filters technician assignments. Client walks the supported pages and stores returned server versions locally. |
| `GET /api/requests/:id` | Authenticated request snapshot with `version`. |
| `PATCH /api/requests/:id/status` | JSON `{ status, baseVersion }`; requires `Idempotency-Key` and `X-Request-ID`; returns updated request or 409 with latest version. Server idempotency is implemented in the request service. |
| `GET/POST /api/requests/:id/reports` | POST report JSON; requires `Idempotency-Key` and `X-Request-ID`; returns created report. Server idempotency is implemented in the report service. |
| `POST /api/telemetry` | Single telemetry event; optional idempotency key and request ID pairing. |
| `POST /api/telemetry/batch` | JSON `{ events }`, 1–100 events; returns `{ received, results }`; each result contains a persisted `telemetry.id` and location validation result. The current backend processes each batch member using a derived stable key (`batch-key:index`). |
| `PATCH /api/technicians/:id/availability` | JSON `{ isAvailable }`; route exists but currently does not enforce idempotency headers. |

Backend work still required for full offline coverage:

1. `telemetrySchema` currently requires numeric `accuracyM`, while real prepared GPS records can have no accuracy. Accept `null`/missing accuracy and preserve it as unknown; the client deliberately does not invent a value. The current client keeps such records locally and reports backend validation failures.
2. The request-list API has page pagination but no `updatedAt` cursor or deletion/tombstone feed. Add an authenticated incremental mission sync contract (cursor or `updatedAt` plus stable pagination and tombstones) before relying on incremental refresh for large assignment sets. The client currently walks all pages on startup/reconnect and records its last successful download.
3. If availability updates are to be retried with the same idempotency guarantees as mission/report mutations, enforce a per-user idempotency key and request hash in that endpoint. The boolean assignment is naturally repeatable, but the route does not currently persist/check an idempotency record.
4. Existing batch telemetry returns per-row results but does not define a rejected-row error contract beyond HTTP validation errors. Add explicit item-level acceptance/rejection codes if the service later supports partial validation responses.
5. The telemetry API requires numeric accuracy and coordinates, so it cannot accept truthful null-accuracy GPS records or accelerometer-only activity events. Extend the backend contract for dataset replay, nullable accuracy, and sensor-only event types; keep replay events from mutating live technician location.

Do not treat these backend items as implemented by the Technician client. Server-side idempotency is present for mission status, reports, and telemetry, but not availability.

## Offline testing

Use the existing Vitest suite with `fake-indexeddb`; network calls are mocked. For manual browser checks, sign in while online, open **صف آفلاین**, queue a status/report, use browser DevTools Network → Offline, refresh and verify local values, then restore connectivity and run sync. The `/sensor` screen reads datasets from its own application host; GPS/HAPT replay events remain in Dexie and are batched for upload when available. The current backend schema may reject events that truthfully have no GPS accuracy/coordinates; those records remain failed for inspection until the backend contract is extended.
