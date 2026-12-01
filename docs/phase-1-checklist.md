# Phase 1 implementation checklist

- [x] Inspect the existing app, package versions, Prisma schema, migrations, APIs, tests, environment templates, and datasets.
- [x] Preserve the existing central server and its API modules, UI, migrations, seed, and dataset files.
- [x] Add independently runnable workspace entries for the central server and technician client.
- [x] Add shared API types and validation contracts.
- [x] Add a technician client that authenticates over HTTP and uses bearer authorization without browser persistent token storage.
- [x] Make battery and temperature telemetry nullable; add a data-preserving migration.
- [x] Expand smart-assignment decision details and preserve existing transactional capacity locking.
- [ ] Run Prisma generation, type checking, lint, test suite, migration deployment, and production builds where available.

## Inspection notes

- Existing stack: Next.js 16.4.6, React 19.3.0, TypeScript 5.x, Prisma 7.10.1, Zod 4.6.7, and Vitest 5.1.1.
- Existing data has two checked-in migrations. The second migration normalizes legacy request states without deleting rows.
- Existing backend modules already cover authentication, requests, technicians, assignment, telemetry, reports, statistics, cache invalidation, idempotency, and OpenAPI.
- Dataset files remain under `moreData/clientData`; their detailed parsing and replay are Phase 2 work.
