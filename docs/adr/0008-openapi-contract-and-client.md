# 0008 — OpenAPI as the contract, generated TypeScript client

- Status: accepted
- Date: 2026-11-28

## Decision

FastAPI generates the OpenAPI document; `apps/api/scripts/export_openapi.py` writes it (sorted,
stable) to `packages/api-client/openapi.json`. `@hey-api/openapi-ts` (MIT) generates types and a
fetch-based SDK into `packages/api-client/src/generated`. Operation ids are the route function
names (`listHomes`, `createHome`, …). No API type is written by hand in the web app.

`make codegen-check` regenerates everything and fails on `git diff`, so a backend change that
breaks the client fails CI in the same PR.

### Consequences

- The generated code does not compile under `exactOptionalPropertyTypes`; the web app disables
  only that flag (ADR 0010).
- `@hey-api/openapi-ts` is pre-1.0: pinned exactly, upgrades reviewed manually.
