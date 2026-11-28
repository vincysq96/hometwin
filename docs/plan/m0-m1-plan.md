# HomeTwin — Delivery plan for M0 and M1

Status: accepted (living document, updated at the end of each milestone)
Date: 2026-11-28

This document is the output required by the brief *before* writing code: detailed plan for M0–M1,
folder structure, initial ADR list, main risks and mitigations.

---

## 1. Guiding decisions (summary)

| Topic | Decision | ADR |
|---|---|---|
| Repo | pnpm workspaces (JS) + uv workspace (Python) in one monorepo | 0001 |
| Scene schema single source | **JSON Schema (draft 2020-12) files are the source of truth**, one file per schema version; Zod (TS) and Pydantic v2 (Python) are generated and committed; CI fails on drift | 0002 |
| Coordinates & units | metres, right-handed, **Y-up**, floor plane = XZ, rotations as yaw radians around +Y for furniture (full quaternion reserved) | 0003 |
| Auth | OIDC Authorization Code + PKCE handled **server-side by the API (BFF pattern)**; browser only holds an opaque, HttpOnly, Secure, SameSite=Lax session cookie; CSRF double-submit token; Keycloak in compose | 0004 |
| Job queue | **Celery + Redis broker**, job state persisted in PostgreSQL (`reconstruction_jobs`) as the source of truth, progress via SSE with polling fallback | 0005 |
| Object storage | S3 API only (boto3). Local default **SeaweedFS (Apache-2.0)** instead of MinIO (AGPL server, community images no longer published since late 2025) | 0006 |
| API architecture | Hexagonal / clean: `domain` (pure) ← `application` (use cases, ports) ← `infrastructure` (SQLAlchemy, S3, OIDC) / `interfaces.http` (FastAPI) | 0007 |
| API contract | OpenAPI generated from FastAPI is exported to `packages/api-client/openapi.json`; TS client generated with `@hey-api/openapi-ts`; CI fails on drift | 0008 |
| Errors | RFC 9457 Problem Details everywhere (`application/problem+json`) | 0007 |
| Frontend state | Zustand store per editor document; all mutations go through **Commands** (`do/undo`) on a history stack; React components never mutate the scene directly | 0009 (M1) |
| Toolchain versions | TypeScript pinned to 6.0.x (typescript-eslint supports `<6.1`); TS 7 (native) re-evaluated later | 0010 |
| Observability | structlog JSON logs + correlation ID middleware; OpenTelemetry SDK, exporter enabled by env (`OTEL_EXPORTER_OTLP_ENDPOINT`), off by default | 0011 |
| Asset pipeline (M1) | CC0 sources only (Poly Haven, Kenney, ambientCG); glTF-Transform (MIT) for meshopt + KTX2, LODs, thumbnails; gltf-validator in CI | 0012 (M1) |

## 2. Folder structure

```
.
├── apps/
│   ├── web/                 React + Vite + R3F editor (TS strict)
│   │   ├── src/
│   │   │   ├── app/         routing, providers, layout
│   │   │   ├── features/    auth, homes, editor (M1), catalog (M1)
│   │   │   ├── domain/      framework-free editor logic (commands, geometry, collisions)
│   │   │   ├── i18n/        it, en
│   │   │   └── lib/         api client wiring, csrf, query client
│   │   └── e2e/             Playwright
│   ├── api/                 FastAPI service
│   │   ├── src/hometwin_api/
│   │   │   ├── domain/          entities, value objects, domain errors (no framework imports)
│   │   │   ├── application/     use cases + ports (repositories, storage, identity)
│   │   │   ├── infrastructure/  sqlalchemy models/repos, s3, oidc, sessions, settings
│   │   │   └── interfaces/http/ routers, schemas (DTOs), middleware, problem details
│   │   ├── migrations/      Alembic
│   │   └── tests/           unit / integration (Testcontainers) / security (IDOR)
│   └── worker/              Celery worker (ML pipeline stages from M2)
├── packages/
│   ├── scene-schema/
│   │   ├── schema/          scene.v1.schema.json  (SOURCE OF TRUTH)
│   │   ├── src/             generated zod + hand-written migrations registry (TS)
│   │   ├── python/          hometwin_scene_schema (generated Pydantic + migrations)
│   │   └── fixtures/        valid/invalid example scenes shared by TS + Python tests
│   ├── api-client/          openapi.json + generated TS client
│   └── catalog/             (M1) asset manifest, pipeline scripts, licenses
├── infra/
│   ├── docker/              Dockerfiles (non-root, pinned by digest)
│   ├── keycloak/            dev realm export
│   ├── seaweedfs/           S3 config
│   └── compose/             docker-compose.yml (+ override for dev)
├── docs/
│   ├── adr/                 MADR records
│   ├── security/            threat-model.md
│   ├── plan/                this file, milestone reports
│   └── architecture.md      C4 diagrams (Mermaid)
├── .github/workflows/       ci.yml, security.yml, release.yml
├── .devcontainer/
├── Makefile
└── (LICENSE, NOTICE, README, SECURITY, CONTRIBUTING, CODE_OF_CONDUCT, THIRD_PARTY_LICENSES)
```

## 3. M0 — Foundations (detailed)

Goal: `make setup && make dev` brings up the whole stack; a user can log in through Keycloak and
see an (empty) list of their homes; CI pipeline defined and passing locally.

| # | Work item | Done when |
|---|---|---|
| 0.1 | Repo hygiene: LICENSE (Apache-2.0), NOTICE, .editorconfig, .gitignore, gitleaks + pre-commit, Conventional Commits (commitlint), Renovate | files present, `pre-commit run -a` passes |
| 0.2 | pnpm + uv workspaces, Makefile targets `setup dev test lint typecheck e2e seed codegen` | targets run on Linux/macOS/devcontainer |
| 0.3 | `scene-schema` v1: JSON Schema, codegen to Zod + Pydantic, migration registry (`migrate(doc) -> latest`), shared fixtures, tests in both languages | drift check + tests green |
| 0.4 | API skeleton: settings, structlog + correlation ID, Problem Details, security headers, CORS allow-list, rate limiting, health (`/healthz`) & readiness (`/readyz` checks DB, Redis, S3) | unit + integration tests |
| 0.5 | Persistence: SQLAlchemy 2 async, Alembic initial migration (users, homes, sessions-in-redis) | migration up/down tested on real Postgres (Testcontainers) |
| 0.6 | Auth BFF: `/auth/login`, `/auth/callback`, `/auth/logout`, `/auth/me`, server-side sessions in Redis, CSRF token, user provisioning on first login | integration tests with a fake OIDC provider + e2e against Keycloak |
| 0.7 | First resource with authz: `Home` CRUD (owner-scoped) incl. **IDOR tests** (user B cannot read/update/delete user A's home → 404) | tests green |
| 0.8 | OpenAPI export + generated TS client; drift check | `make codegen` idempotent |
| 0.9 | Worker skeleton: Celery app, `ping` task, health command, job-state table design (implemented in M2) | worker starts in compose, task round-trip test |
| 0.10 | Web skeleton: Vite + React + TS strict, Radix, i18n it/en, TanStack Query, auth guard, homes list, R3F canvas smoke (empty scene), Vitest | unit tests + build |
| 0.11 | Docker Compose: postgres, redis, seaweedfs, keycloak (+ realm import), api, worker, web; dev hot reload | `make dev` brings it up healthy |
| 0.12 | Prod Dockerfiles: multi-stage, non-root, pinned digests, read-only FS | Trivy scan without HIGH/CRITICAL fixable |
| 0.13 | CI (GitHub Actions): lint, typecheck, unit, integration, codegen drift, build, e2e (compose), gitleaks, CodeQL, pip-audit, pnpm audit, Trivy, SBOM on release | workflows valid; local equivalents green |
| 0.14 | Docs: README quickstart, architecture.md (C4), ADR 0001–0011, threat model v0, SECURITY, CONTRIBUTING, CoC, THIRD_PARTY_LICENSES | reviewed |
| 0.15 | e2e smoke (Playwright): login via Keycloak → homes page shows user name | green locally |

## 4. M1 — Manual modelling (detailed)

Goal: e2e creates a home with 3 rooms, furnishes it, saves a variant, reopens it identical.

| # | Work item | Notes |
|---|---|---|
| 1.1 | Domain model: Floor, Room, Wall, Opening, FurnitureItem, Variant, CatalogAsset in schema v1 (already) + DB tables; scene stored as validated JSONB document per Home (geometry) + per Variant (layout/materials) | optimistic concurrency via `version` column, `If-Match` header → 412 on conflict |
| 1.2 | Editor domain (TS, framework-free): command pattern (`AddWall`, `MoveFurniture`, `RotateFurniture`, `Delete`, `Duplicate`, `Batch`), unlimited undo/redo, geometry helpers (wall polygons, room polygons from walls), OBB collision (SAT), snap to grid & walls | ≥ 80 % coverage |
| 1.3 | 2D plan editor (SVG): draw walls, place openings, dimensions/quotes, keyboard ops | accessible: all ops via property panel |
| 1.4 | 3D view (R3F): walls extruded with openings (CSG-free: wall split into segments around openings), floor, orbit / top / first-person cameras | synced with 2D through the same store |
| 1.5 | "Rooms from text": deterministic parser (rules only in M1) for "living room 5x4 m, height 2.70" → parametric room | LLM path is M2 |
| 1.6 | Catalog: 20–30 CC0 assets (Kenney furniture kit CC0 + Poly Haven models), manifest with category, real dimensions, style tags, license, author, source; pipeline glTF-Transform → meshopt + KTX2, 2 LODs, thumbnails; gltf-validator in CI | each asset’s license recorded |
| 1.7 | Furniture placement: drag from catalog, gizmo translate/rotate on plane, snap, collisions (visual warning, not blocking), property panel, duplicate/delete | |
| 1.8 | Variants: create/rename/duplicate variant; autosave (debounced) with conflict UI | |
| 1.9 | Performance: instancing for repeated assets, LOD switching, lazy GLB loading, budgets in CI (bundle size via size-limit, scene load time via Playwright trace) | 60 fps target measured manually on reference laptop and documented |
| 1.10 | e2e acceptance: create 3-room home → furnish → save → reload → deep-equal scene JSON + screenshot comparison | |
| 1.11 | Threat model update (new: scene documents, asset serving) | |

## 5. Initial ADR list

0001 Monorepo layout and tooling (pnpm + uv) ·
0002 Scene schema single source of truth (JSON Schema → Zod + Pydantic) ·
0003 Units and coordinate system ·
0004 Authentication: OIDC with BFF and server-side sessions ·
0005 Background jobs: Celery + Redis, state in PostgreSQL ·
0006 Object storage: S3 API, SeaweedFS as local default (deviation from MinIO) ·
0007 API architecture (clean/hexagonal) and RFC 9457 errors ·
0008 OpenAPI as contract and generated TS client ·
0009 Editor state: Zustand + command pattern (M1) ·
0010 TypeScript version pin ·
0011 Observability (structlog, OpenTelemetry) ·
0012 3D asset pipeline (M1) ·
0013 Candidate ML models for layout and furniture (before M2) ·
0014 Plugin/layer system for future domains such as smart devices (M1).

## 6. Main risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Reconstruction quality from few photos is low | Core value prop | "AI proposes, user corrects": every AI output is editable; parametric fallback from text; measure error on a ground-truth dataset and publish numbers (M2) |
| ML model licences (many weights are NC or exclude the EU, e.g. some Llama/SAM-derived weights) | Legal | Licence check is a gate in ADR 0013; incompatible models only as optional isolated plugins; THIRD_PARTY_LICENSES.md maintained |
| CPU-only inference too slow | UX | Async jobs with progress; small/quantised models (ONNX Runtime); per-stage timeouts; resize inputs |
| Scope creep / huge brief | Delivery | Strict milestone gates and reports; M0 has no ML |
| Schema evolution breaking saved scenes | Data loss | Versioned schema + migrations with fixtures for every version; server always migrates on read |
| Privacy of home photos | Trust, GDPR | EXIF strip + re-encode, private buckets, short-lived presigned URLs, owner-only authz, account deletion purges storage, no PII in logs |
| 3D performance with 80 items | UX | Instancing, LOD, meshopt/KTX2, budgets in CI |
| Windows contributors (no `make`) | Onboarding | devcontainer + documented WSL path; Makefile commands are thin wrappers over pnpm/uv |
| Upstream image/licence changes (MinIO precedent) | Ops | S3 abstraction, images pinned by digest, Renovate |
| CI cannot be verified until the repo is pushed to GitHub | Process | Every CI job has a local Make target that runs the same commands; report states clearly what was run locally |
