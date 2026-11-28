# M0 report — Foundations

Date: 2026-11-29 · Status: **functionally complete locally; GitHub CI not yet executed** (no remote).

## What was built

| Area | Delivered |
|---|---|
| Repo & tooling | pnpm 10 + uv workspaces, Makefile (`setup dev test lint typecheck e2e seed codegen audit up-prod …`), Prettier/ESLint (type-aware, jsx-a11y), Ruff + mypy strict, pre-commit (gitleaks, ruff, prettier), Renovate, devcontainer, Apache-2.0, NOTICE, CoC, SECURITY, CONTRIBUTING, CHANGELOG |
| Scene schema v1 | JSON Schema source → TS types + **CSP-safe Ajv standalone validators** + Pydantic v2 models; Python also validates with the same JSON Schema (identical semantics); integrity checks and migration framework mirrored in TS/Python; 18 shared fixtures (15 invalid cases with expected error codes) |
| API (FastAPI) | Clean architecture; OIDC **BFF** (Auth Code + PKCE, hand-rolled strict RP on httpx + joserfc), server-side sessions in Valkey, `__Host-` HttpOnly cookie, CSRF token + Origin check, rate limiting, security headers, RFC 9457 errors, correlation IDs, structlog JSON logs without PII, OpenTelemetry (opt-in), `/healthz` `/readyz`, Homes CRUD owner-scoped with ETag/If-Match, Alembic migrations, dev seed |
| Worker | Celery on Valkey, JSON-only, acks-late, time limits, `ping` task (round-trip verified in compose) |
| Web | React 19 + Vite 8 + R3F; auth via BFF; homes list + accessible create dialog; it/en i18n; route error boundary; lazy 3D viewer of the sample scene validated in the browser; CSP nonce support |
| API client | OpenAPI exported from FastAPI → `@hey-api/openapi-ts` SDK; drift check |
| Infra | `compose.yaml` (Postgres, Valkey, SeaweedFS + idempotent bucket init, Keycloak with imported realm, migrate, api, worker, web) and `compose.prod.yaml` (hardened images: non-root uid 10001, read-only rootfs, `cap_drop: ALL`, `no-new-privileges`; Caddy with strict CSP + per-request nonce). All images pinned by digest. Secrets generated into `.env` by `make setup` |
| CI/CD (defined) | `ci.yml` (lint, typecheck, codegen drift, TS/Py tests with coverage gates, bundle budget, e2e on dev **and** prod-like stacks), `security.yml` (gitleaks, pnpm audit + pip-audit, CodeQL, Trivy images + config, non-root check), `release.yml` (release-please, push to GHCR, cosign keyless signing, CycloneDX SBOM). Actions pinned by commit SHA |
| Docs | [Plan](m0-m1-plan.md), [architecture (C4)](../architecture.md), ADR 0001–0008, 0010, 0011, [threat model](../security/threat-model.md), [third-party licences](../../THIRD_PARTY_LICENSES.md) |

## How to try it

```sh
make setup        # deps, .env with random secrets, images
make dev          # http://localhost:5173 — sign in as `demo` (password: KEYCLOAK_DEMO_PASSWORD in .env)
make seed         # sample home for the demo user
make test lint typecheck
make dev-detached && make e2e
make up-prod && make e2e-prod   # hardened stack on http://localhost:8088
```

On Windows without GNU make: devcontainer or WSL; the README lists the underlying commands.

## Verification actually performed (this machine, Windows 11 + Docker Desktop)

| Check | Result |
|---|---|
| ESLint, Prettier, Ruff (lint + format) | ✅ clean |
| tsc strict (all packages), mypy strict (34 files) | ✅ clean |
| Codegen drift (schema, Pydantic, OpenAPI, client) | ✅ none |
| scene-schema TS: 37 tests | ✅ 100 % lines |
| web: 23 tests | ✅ 95.5 % lines |
| scene-schema Python: 39 tests | ✅ 100 % |
| API: 59 tests (44 unit + 15 integration on real PostgreSQL 17 + Valkey 8 via Testcontainers) | ✅ 91 % |
| worker: 2 tests | ✅ 100 % |
| Bundle budget (brotli): initial 127.9/135 kB, 3D chunk 201.7/210 kB | ✅ |
| Playwright e2e on dev stack: landing a11y, 3D demo, Keycloak login → create home → reload → logout, axe WCAG 2.2 AA, zero console errors | ✅ 3/3 |
| Same e2e on the hardened production-like stack with strict CSP | ✅ 3/3 |
| gitleaks on all tracked files | ✅ 0 findings |
| Trivy (api, worker, web images), HIGH/CRITICAL fixable | ✅ 0 after fixes, 1 accepted with expiry (below) |

**Not verified:** the GitHub Actions workflows themselves have never run (no remote). CodeQL,
`pnpm audit`, `pip-audit`, Trivy config scan and the release job were not executed locally. The
acceptance criterion "CI is green" is therefore **open** until the repo is pushed.

## Tests added (highlights)

- OIDC attacks: forged key, `alg: none`, HS256 confusion, wrong nonce/aud/iss, expired, missing
  `sub`, multi-audience without `azp`, key rotation, unreachable provider.
- **IDOR**: user B gets 404 (indistinguishable from a non-existent id) on GET/PATCH/DELETE of A's
  home, empty list.
- CSRF missing/wrong token, cross-origin request, open redirect, replayed/forged OAuth state,
  stolen cookie after logout, rate limit 429, optimistic concurrency 428/412, problem+json shape,
  security headers, readiness with failing storage, migrations up/down + model/migration drift.

## Bugs found by the pipeline and fixed during M0

1. Ajv "ESM" standalone output still `require()`s a runtime helper → broke in the browser
   (found by e2e). Codegen now inlines it and fails if any `require` remains.
2. Docker Desktop does not forward file events into bind mounts → containerised Vite/uvicorn
   served stale code. Polling watchers enabled in the dev stack.
3. Missing `.dockerignore` (build context would have included host `node_modules` and `.env`).
4. Caddy's file capability is rejected under `cap_drop: ALL` + `no-new-privileges` → stripped.
5. Radix scroll-lock injects `<style>` → blocked by strict CSP → per-request nonce (no
   `unsafe-inline`).
6. Fixable CVEs in base images (Debian pam/zstd, Caddy Go stdlib) → bases bumped, security updates
   applied.

## Known limitations

- Keycloak runs in dev mode in both stacks; no production Keycloak guide yet.
- Accepted Trivy finding: CVE-2026-78661 (golang.org/x/net HTTP/2 DoS) in Caddy 2.11, the latest
  release; Caddy serves HTTP/1.1 only here. Expires 2027-01-31 in `.trivyignore.yaml`.
- No account export/deletion yet (GDPR), no upload pipeline (M2).
- 3D viewer is a smoke test: walls are boxes without openings cut.
- `apps/web` disables `exactOptionalPropertyTypes` because of the generated client (ADR 0010).
- TypeScript pinned to 6.0 (typescript-eslint does not support TS 7 yet).
- Worker logs are not yet structured JSON.
- Dev web container runs as root (to own its node_modules volumes); production images are non-root.

## Technical debt

| Item | Plan |
|---|---|
| `@react-three/drei` pulls large transitive packages; 3D chunk ~202 kB brotli | Use three's `OrbitControls` directly in M1; target < 160 kB |
| Initial chunk 128 kB brotli | Audit with a bundle visualiser in M1; target 100 kB |
| Request body size limit only via schema bounds | Explicit limit at proxy and API in M1 |
| Valkey without auth inside the compose network | `requirepass`/ACL for multi-host deployments |
| ADR 0009 (editor state), 0012 (asset pipeline), 0013 (ML models), 0014 (plugin layers) | Written at the start of M1 / before M2 |

## Decisions that need your attention

These were taken as the safer/reversible option and documented; tell me if you disagree:

1. **SeaweedFS instead of MinIO** (ADR 0006) — MinIO no longer publishes community images.
2. **Valkey instead of Redis** (ADR 0005) — Redis ≥ 7.4 licences are not Apache-friendly.
3. **JSON Schema + Ajv instead of Zod** as schema source (ADR 0002) — CSP-safe, language-neutral.
4. **BFF auth** (tokens never in the browser) rather than an SPA OIDC client (ADR 0004).
5. Project name "HomeTwin" and the security contact (GitHub private reporting) are placeholders.

## Proposal for M1

Follow the M1 table in the [plan](m0-m1-plan.md): scene persistence (geometry per home, layout
per variant, ETag autosave), framework-free editor domain with command-pattern undo/redo and OBB
collisions, SVG 2D plan editor synced with the 3D view (walls with real openings), rooms from text
(rule parser), first 20–30 CC0 catalogue assets with the glTF-Transform pipeline and
gltf-validator in CI, variants, and the acceptance e2e (3 rooms → furnish → save → reopen
identical). Before coding: ADR 0009 and 0012.
