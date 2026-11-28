# 0007 — API architecture (clean / hexagonal) and RFC 9457 errors

- Status: accepted
- Date: 2026-11-28

## Decision

Package layout in `apps/api/src/hometwin_api`, dependencies pointing inwards:

- `domain/` — entities, value rules, domain errors. Pure Python; no FastAPI/SQLAlchemy imports.
- `application/` — use cases and ports (`Protocol`s: repositories, unit of work, clock). Every use
  case takes the acting user id and **authorisation is part of the query** (`get_for_owner`), so a
  foreign id is indistinguishable from a missing one (404, no existence oracle).
- `infrastructure/` — adapters: SQLAlchemy, Valkey sessions, OIDC, S3, rate limiter, logging.
- `interfaces/http/` — FastAPI routers (parse → use case → render), middleware, DTOs, composition
  root (`Container`).

Errors: every non-2xx response is `application/problem+json` (RFC 9457) with `type`
(`urn:hometwin:problem:<code>`), `title`, `status`, `detail`, `instance`, `correlationId`, and
`errors` for validation failures. Unhandled exceptions are logged with stack trace and correlation id
and returned as a generic 500.

Concurrency: mutable resources carry `version`; responses send `ETag: "<version>"`; updates require
`If-Match` (428 if missing, 412 + current ETag on conflict). This is the base for M1 autosave.

### Consequences

Use cases are unit-tested with in-memory fakes; adapters and HTTP with real PostgreSQL/Valkey via
Testcontainers.
