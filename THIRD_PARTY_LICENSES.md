# Third-party licences

HomeTwin is Apache-2.0. Everything in the default build and runtime must be Apache-2.0 compatible.
Incompatible components may only exist as optional, isolated, documented plugins.

Last reviewed: 2026-11-28 (M0). Full transitive inventories are regenerated with:

```sh
corepack pnpm licenses list --prod
uv run --with pip-licenses pip-licenses --from=mixed
```

and every release ships CycloneDX SBOMs per image (see `.github/workflows/release.yml`).

## Summary of the transitive dependency trees (M0)

| Ecosystem | Licences found | Notes |
|---|---|---|
| npm (production) | MIT (154), Apache-2.0 (17), ISC, BSD-2/3-Clause, BlueOak-1.0.0, 0BSD | All permissive |
| Python (all groups) | MIT, BSD-2/3-Clause, Apache-2.0, PSF-2.0, MIT-0, MPL-2.0 | MPL-2.0 (`certifi`, `pathspec`): file-level weak copyleft, used unmodified — compatible |

No GPL, LGPL or AGPL component is linked into any HomeTwin artefact.

## Direct dependencies

### Web (`apps/web`, `packages/*`)

| Package | Licence | Purpose |
|---|---|---|
| react, react-dom | MIT | UI |
| three | MIT | 3D rendering |
| @react-three/fiber, @react-three/drei | MIT | React renderer for three.js, helpers |
| @tanstack/react-query | MIT | Server state |
| react-router | MIT | Routing |
| @radix-ui/react-dialog | MIT | Accessible dialog |
| i18next, react-i18next, i18next-browser-languagedetector | MIT | i18n (it, en) |
| get-nonce | MIT | CSP nonce for runtime-injected styles |
| ajv (build time only) | MIT | Standalone validator generation |
| json-schema-to-typescript (build) | MIT | Types from JSON Schema |
| @hey-api/openapi-ts (build) | MIT | API client generation |
| vite, @vitejs/plugin-react, vitest, @playwright/test, @axe-core/playwright (MPL-2.0, dev only), eslint, typescript-eslint, prettier, size-limit | MIT / Apache-2.0 / MPL-2.0 | Tooling (not shipped) |

Note: `@react-three/drei` pulls `@mediapipe/tasks-vision` (Apache-2.0), `hls.js` (Apache-2.0)
and `@dimforge/rapier3d-compat` (Apache-2.0) transitively. They are tree-shaken from the bundle
except where used; replacing drei's `OrbitControls` with three's own is planned in M1 to shrink the
viewer chunk.

### API and worker (`apps/api`, `apps/worker`, `packages/scene-schema/python`)

| Package | Licence | Purpose |
|---|---|---|
| fastapi, starlette | MIT, BSD-3-Clause | HTTP framework |
| uvicorn | BSD-3-Clause | ASGI server |
| pydantic, pydantic-settings | MIT | Validation, settings |
| sqlalchemy, alembic | MIT | ORM, migrations |
| asyncpg | Apache-2.0 | PostgreSQL driver |
| httpx | BSD-3-Clause | HTTP client (OIDC) |
| joserfc | BSD-3-Clause | JWT/JWK verification |
| redis (redis-py) | MIT | Valkey client |
| structlog | MIT OR Apache-2.0 | Structured logging |
| boto3 | Apache-2.0 | S3 client |
| opentelemetry-* | Apache-2.0 | Tracing |
| jsonschema | MIT | Structural validation (same schema as Ajv) |
| celery, kombu | BSD-3-Clause | Background jobs |
| datamodel-code-generator (dev) | MIT | Pydantic generation |
| pytest, testcontainers, ruff, mypy, pip-audit (dev) | MIT / Apache-2.0 | Tooling (not shipped) |

## Runtime services (separate processes, not linked)

| Service | Licence | Note |
|---|---|---|
| PostgreSQL 17 | PostgreSQL Licence | |
| Valkey 8 | BSD-3-Clause | Chosen over Redis ≥ 7.4 (RSAL/SSPL/AGPL), ADR 0005 |
| SeaweedFS 4.55 | Apache-2.0 | Chosen over MinIO (AGPL, no community images), ADR 0006 |
| Keycloak 26 | Apache-2.0 | Replaceable by any OIDC provider |
| Caddy 2 | Apache-2.0 | Production web server |

## ML models and weights

None yet. ADR 0013 (before M2) compares candidates; every adopted model will be listed here with
the licence of **code and weights separately**, training-data restrictions and territorial limits.

## 3D assets and materials

None yet. M1 catalogue: CC0 only (Poly Haven, Kenney, ambientCG), with per-asset author, source
URL and licence in `packages/catalog`.

## Documentation texts

`CODE_OF_CONDUCT.md`: Contributor Covenant 2.1 (CC BY 4.0).
