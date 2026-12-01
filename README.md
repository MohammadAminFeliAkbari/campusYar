# CampusYar

CampusYar is a modular monolith for campus maintenance management. The Next.js App Router serves the UI and JSON REST endpoints in one project. UI code talks to backend features through HTTP; Route Handlers delegate to domain modules, while Prisma access stays in server-only modules.

## Structure

```text
app/                         App Router pages and REST Route Handlers
src/components/              UI components (HTTP clients only)
src/modules/<module>/        Domain validation and business logic
src/lib/server/              Server-only environment and Prisma setup
prisma/schema.prisma          PostgreSQL data model
prisma/migrations/            Generated database migrations
```

Modules: auth, users, technicians, requests, assignment, telemetry, reports, idempotency, and cache. They are boundaries inside one deployable app, not separate services.

## Local setup

Requirements: Node.js 22.12+, npm, and Docker Compose.

1. Copy `.env.example` to `.env`, set a random `JWT_SECRET` of at least 32 characters, and update database credentials for your environment. `.env` is ignored by Git. Keep credentials server-side; never prefix them with `NEXT_PUBLIC_`.
2. Start PostgreSQL and Redis with `docker compose up -d`.
3. Install dependencies with `npm install` (Prisma Client is generated automatically).
4. Apply the checked-in initial migration:

   ```bash
   npm run db:deploy
   ```

5. Start the app with `npm run dev`.

For schema changes during development, use `npm run db:migrate -- --name describe_change`, then commit the generated migration. Use `npm run db:studio` to inspect the local database. Compose reads `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, and `REDIS_PORT` from the environment; defaults support local development. Redis is available at `REDIS_URL` for future cache module integration.

## Development

- `npm run lint` checks lint rules.
- `npm test` runs Vitest.
- `npm run db:generate` regenerates the Prisma client after schema changes.

The starter UI calls `GET /api/health` as JSON. Domain APIs should follow the same Route Handler → module service → repository boundary and validate external input with Zod.

## API and account roles

Authentication endpoints are `POST /api/auth/register` and `POST /api/auth/login`; protected endpoints require `Authorization: Bearer <token>`. Public registration always creates a reporter account and rejects a client-supplied role. Technician and supervisor roles are enforced from the stored user record and must be provisioned through a trusted administrative process.

Maintenance APIs include request create/list, supervisor assignment, status updates with `base_version`, technician telemetry ingestion, and assigned-technician repair reports. See the Route Handlers under `app/api/` and their service schemas for request and response details.

Interactive Swagger UI is available at `/api-docs` and `/docs`; the OpenAPI 3.1 document is served from `/api/openapi`.
