# CampusYar (پردیس‌یار)

CampusYar is a modular monolith central server plus an independently runnable technician web client. The client communicates with the server only through its JSON HTTP API. The technician client has no Prisma dependency and no direct database connection.

## Workspace layout

```text
app/                         Central Next.js App Router server and REST APIs
src/modules/                 Server business logic and repositories
apps/server/                 Workspace commands for the preserved central app
apps/technician-client/      Independent Next.js technician app (port 3001)
packages/shared-types/       Shared API DTOs
packages/shared-validation/  Shared Zod contracts
prisma/                      PostgreSQL schema and data-preserving migrations
moreData/clientData/         Original GPS and activity datasets (Phase 2)
```

The central app remains at the repository root to preserve existing source paths, migrations, and deployment behavior. Start it with `npm run dev` or `npm run dev:server`. Start the technician app independently with `npm run dev:technician`. They use `http://localhost:3000` and `http://localhost:3001` respectively.

The technician login keeps the bearer token only in application memory and calls the central API. On logout or page reload it must authenticate again. Local browser storage is not used for credentials. Set `NEXT_PUBLIC_SERVER_API_URL` to the reachable server API base URL when opening the technician app from another device. Local development CORS permits origins on port 3001; in production, add the technician app's exact origin to the comma-separated `TECHNICIAN_CLIENT_ORIGINS` setting in the server `.env`.

## Offline synchronization (Phase 3)

Open the technician Sensor Simulation at `http://localhost:3001/` and the focused offline workbench at `http://localhost:3001/offline`. The browser IndexedDB database `campusyar-technician` contains `drafts`, `operations`, `telemetry`, `conflicts`, `metadata`, and `replay` object stores. Pending operations keep their original payload, operation ID, creation time, base version, idempotency key, request ID, retry count, and last error. Successful operations remain in local history; repair drafts are retained after submission until the technician removes them.

The sync service serializes triggers within a tab and atomically claims each operation in IndexedDB with an expiring lease across tabs. It sends operations in creation order, uses a 12-second request timeout, and allows five total attempts with 1, 2, 4, and 8-second retry delays. Validation, authorization, not-found, and conflict responses stop automatic retries. Conflicts preserve both submitted data and the server's latest record for explicit review. Bearer tokens exist only in page memory, never in IndexedDB or localStorage.

The offline workbench exposes development-only controls for disconnect, timeout, server failure, and lost response after commit. The sensor replay page queues failed telemetry records in the same IndexedDB operation store. Each changing request uses `Idempotency-Key` and `X-Request-ID`; the server serializes duplicates by database advisory lock and writes the result in the same PostgreSQL transaction as the mutation. Idempotency records expire after 24 hours; run `npm run db:cleanup-idempotency` periodically to remove expired rows. The migration is additive and does not reset existing data.

Request status changes use atomic conditional updates against `baseVersion`. Request lists and supervisor statistics use a replaceable in-memory cache with a 10-second TTL and `X-Cache: HIT|MISS`; it is process-local and must be replaced with shared storage when deploying multiple server processes. Assignment, authorization, and status decisions always use the database.

API docs: `http://localhost:3000/docs`; OpenAPI JSON: `http://localhost:3000/api/openapi.json`.

## Setup

Requirements: Node.js 22.12+, npm, Docker Compose, and PostgreSQL.

1. Copy `.env.example` to `.env`, use a random `JWT_SECRET` of at least 32 characters, and configure database credentials.
2. Start PostgreSQL with `docker compose up -d`.
3. Install with `npm install`.
4. Apply migrations with `npm run db:deploy`.
5. Run either app with `npm run dev:server` or `npm run dev:technician`.

Useful commands: `npm run db:generate`, `npm run db:seed`, `npm run lint`, and `npm test`.

## Backend

Authentication supports register, login, logout, and current user endpoints. Browser authentication uses an HTTP-only cookie; API tools and the technician client use `Authorization: Bearer <token>`. Public registration always creates a reporter. Role and ownership checks are enforced by server modules.

Requests support list, create, detail, edit, assignment, status transitions, and repair reports. Listing supports paging, sorting, status, priority, building, technician, reporter, and date filters. Mutations use request versions. The request lifecycle is `OPEN`, `ASSIGNED`, `IN_PROGRESS`, `RESOLVED`, or `CANCELED`.

Technician assignment locks candidate technician rows in a database transaction before workload checks, then assigns within the same transaction. It rejects missing, stale, inaccurate, offline, or otherwise unreliable locations. The decision response contains distance, skill match, workload, location timestamp, accuracy, freshness, and decision reason.

The `/docs` and `/api-docs` routes provide Swagger UI; `/api/openapi.json` serves the OpenAPI contract. `prisma/migrations/202612010001_request_status_contract` maps legacy canceled/closed states without deleting requests. Migration `202612010002_nullable_sensor_values` permits absent battery and temperature observations.

## Scope

The original datasets are preserved under `moreData/clientData`. Prepared offline replay data, GPS filtering, activity classification, battery-aware batching, and the Sensor Simulation page are implemented in Phase 2. Run `npm run sensor:prepare` and `npm run sensor:evaluate` to reproduce the prepared data and baseline evaluation. See [the Phase 2 dataset and sensor notes](docs/phase-2-datasets-and-sensors.md) for source formats, identifiers, evaluation results, and algorithm details. See [the Phase 1 checklist](docs/phase-1-checklist.md) for initial inspection notes.
