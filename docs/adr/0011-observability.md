# 0011 — Observability: structured logs, correlation ids, OpenTelemetry

- Status: accepted
- Date: 2026-11-28

## Decision

- **Logs**: structlog, one JSON object per line on stdout, ISO-8601 UTC timestamps. A middleware
  accepts a well-formed `X-Request-ID` or generates one, binds it to every log line, returns it in
  the response and in problem documents (`correlationId`).
- **Privacy**: access logs contain method, route template, status and duration only — no client
  IP, query string, user agent, cookies or tokens. uvicorn's access log is disabled. A redaction
  processor masks sensitive keys as defence in depth. Users appear only as their internal UUID.
- **Tracing/metrics**: OpenTelemetry SDK with OTLP/HTTP exporter, enabled by
  `HOMETWIN_OTEL_ENABLED=true` and the standard `OTEL_*` variables; off by default (self-hosters
  need no collector). FastAPI instrumented, health probes excluded.
- **Health**: `/api/healthz` (liveness, no dependencies) and `/api/readyz` (PostgreSQL, Valkey, S3,
  each with a 3 s timeout; 503 when any fails). Used by compose healthchecks.

### Consequences

Worker logs still go through Celery's logger in M0; structured worker logs arrive with the first
real pipeline stage (M2).
