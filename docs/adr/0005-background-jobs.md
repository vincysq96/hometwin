# 0005 — Background jobs: Celery on Valkey, job state in PostgreSQL

- Status: accepted
- Date: 2026-11-28

## Context

Reconstruction stages (M2–M3) are CPU-heavy, synchronous ML code (PyTorch/ONNX) running minutes on
CPU. Jobs must be idempotent, retried, time-limited and observable from the UI.

## Considered options

1. Celery (BSD) with a Redis-protocol broker.
2. arq (MIT) — asyncio only; CPU-bound work would block its event loop.
3. Dramatiq (LGPL), RQ, SAQ/Taskiq.

## Decision outcome

Celery: prefork pool isolates CPU-bound tasks in processes, hard (`task_time_limit`) and soft time
limits kill runaway jobs, `acks_late` + `reject_on_worker_lost` re-deliver after crashes, mature
retry primitives. JSON serialisation only (pickle disabled: no code execution from the broker).

**Job state is not stored in Celery.** A `reconstruction_jobs` table (M2) is the source of truth
(status, progress, stage, error, result reference); tasks update it, the API exposes it via SSE with
a polling fallback. Idempotency key = job id; a re-delivered task resumes or no-ops.

**Broker: Valkey** (BSD-3, Linux Foundation fork) instead of Redis ≥ 7.4, whose licences
(RSALv2/SSPL, AGPLv3 from 8.0) are a poor fit for an Apache-2.0 default stack. Protocol compatible;
redis-py (MIT) is the client.

### Consequences

- One more process type to operate; worker concurrency tuned per CPU count.
- Valkey also stores sessions, login state and rate-limit counters (non-persistent, by design).
