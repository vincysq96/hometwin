# Third-party licences

HomeTwin is Apache-2.0. Everything in the default build and runtime must be Apache-2.0 compatible.
Incompatible components may only exist as optional, isolated, documented plugins.

Last reviewed: 2026-11-29 (M1). Full transitive inventories are regenerated with:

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
| zustand | MIT | Editor state store (ADR 0009) |
| ajv (build time only) | MIT | Standalone validator generation |
| json-schema-to-typescript (build) | MIT | Types from JSON Schema |
| @hey-api/openapi-ts (build) | MIT | API client generation |
| @gltf-transform/core, extensions, functions (build) | MIT | Asset pipeline (ADR 0012) |
| meshoptimizer (build + runtime decoder via three.js) | MIT | Geometry compression, LOD simplification |
| sharp (build) | Apache-2.0 | Texture resize / WebP encoding, thumbnails |
| gltf-validator (build) | Apache-2.0 | Khronos glTF validation |
| vite, @vitejs/plugin-react, vitest, @playwright/test, @axe-core/playwright (MPL-2.0, dev only), eslint, typescript-eslint, prettier, size-limit | MIT / Apache-2.0 / MPL-2.0 | Tooling (not shipped) |

Note: `@react-three/drei` pulls `@mediapipe/tasks-vision` (Apache-2.0), `hls.js` (Apache-2.0)
and `@dimforge/rapier3d-compat` (Apache-2.0) transitively. They are tree-shaken from the bundle
except where used (bundle budgets in `apps/web/package.json` are enforced in CI).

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

## 3D assets (furniture catalogue)

All from [Poly Haven](https://polyhaven.com/license), **CC0 1.0** (public domain dedication; no
attribution required, given here anyway). Files are not stored in the repository: they are fetched
at build time from the URLs pinned with SHA-256 in `packages/catalog/catalog.lock.json`, then
optimised (ADR 0012). Author names come from the Poly Haven API.

| Asset | Poly Haven source | Author(s) | Licence |
|---|---|---|---|
| Leather sofa (`sofa-modern-2`) | [sofa_02](https://polyhaven.com/a/sofa_02) | Kirill Sannikov | CC0-1.0 |
| Large fabric sofa (`sofa-modern-3`) | [sofa_03](https://polyhaven.com/a/sofa_03) | Fran Calvente | CC0-1.0 |
| Classic sofa (`sofa-classic`) | [Sofa_01](https://polyhaven.com/a/Sofa_01) | Kirill Sannikov | CC0-1.0 |
| Painted wooden sofa (`sofa-painted-wood`) | [painted_wooden_sofa](https://polyhaven.com/a/painted_wooden_sofa) | Kirill Sannikov | CC0-1.0 |
| Classic armchair (`armchair-classic`) | [ArmChair_01](https://polyhaven.com/a/ArmChair_01) | Kirill Sannikov | CC0-1.0 |
| Lounge chair (`armchair-lounge`) | [mid_century_lounge_chair](https://polyhaven.com/a/mid_century_lounge_chair) | Kuutti Siitonen | CC0-1.0 |
| Modern armchair (`armchair-modern`) | [modern_arm_chair_01](https://polyhaven.com/a/modern_arm_chair_01) | Vibrant Nordic | CC0-1.0 |
| Dining chair (`chair-dining`) | [dining_chair_02](https://polyhaven.com/a/dining_chair_02) | James Ray Cock | CC0-1.0 |
| Painted wooden chair (`chair-painted-wood`) | [painted_wooden_chair_01](https://polyhaven.com/a/painted_wooden_chair_01) | Kuutti Siitonen | CC0-1.0 |
| Rush seat chair (`chair-gallinera`) | [gallinera_chair](https://polyhaven.com/a/gallinera_chair) | Ulan Cabanilla | CC0-1.0 |
| Metal stool (`stool-metal`) | [metal_stool_02](https://polyhaven.com/a/metal_stool_02) | Ulan Cabanilla | CC0-1.0 |
| Large dining table (`table-dining-large`) | [dining_table](https://polyhaven.com/a/dining_table) | Aron Łyczek | CC0-1.0 |
| Round wooden table (`table-round-wood`) | [round_wooden_table_02](https://polyhaven.com/a/round_wooden_table_02) | Ulan Cabanilla | CC0-1.0 |
| Farmhouse table (`table-painted-wood`) | [painted_wooden_table](https://polyhaven.com/a/painted_wooden_table) | Kirill Sannikov | CC0-1.0 |
| Modern coffee table (`coffee-table-modern`) | [modern_coffee_table_01](https://polyhaven.com/a/modern_coffee_table_01) | Amin | CC0-1.0 |
| Industrial coffee table (`coffee-table-industrial`) | [industrial_coffee_table](https://polyhaven.com/a/industrial_coffee_table) | Ulan Cabanilla | CC0-1.0 |
| Round coffee table (`coffee-table-round`) | [coffee_table_round_01](https://polyhaven.com/a/coffee_table_round_01) | Ulan Cabanilla | CC0-1.0 |
| Side table (`side-table`) | [side_table_01](https://polyhaven.com/a/side_table_01) | James Ray Cock | CC0-1.0 |
| Metal desk (`desk-metal`) | [metal_office_desk](https://polyhaven.com/a/metal_office_desk) | Ulan Cabanilla | CC0-1.0 |
| Single bed frame (`bed-single-frame`) | [old_bed_frame](https://polyhaven.com/a/old_bed_frame) | Luca B | CC0-1.0 |
| Carved double bed (`bed-double-gothic`) | [GothicBed_01](https://polyhaven.com/a/GothicBed_01) | Kirill Sannikov | CC0-1.0 |
| Painted nightstand (`nightstand-painted`) | [painted_wooden_nightstand](https://polyhaven.com/a/painted_wooden_nightstand) | Kirill Sannikov | CC0-1.0 |
| Classic nightstand (`nightstand-classic`) | [ClassicNightstand_01](https://polyhaven.com/a/ClassicNightstand_01) | Kirill Sannikov | CC0-1.0 |
| Wooden sideboard (`sideboard-modern`) | [modern_wooden_cabinet](https://polyhaven.com/a/modern_wooden_cabinet) | Patrik Pangerl | CC0-1.0 |
| Display shelves (`shelves-display`) | [wooden_display_shelves_01](https://polyhaven.com/a/wooden_display_shelves_01) | James Ray Cock | CC0-1.0 |
| Steel shelving (`shelves-steel`) | [steel_frame_shelves_01](https://polyhaven.com/a/steel_frame_shelves_01) | James Ray Cock | CC0-1.0 |
| Worn bookshelf (`bookshelf-worn`) | [wooden_bookshelf_worn](https://polyhaven.com/a/wooden_bookshelf_worn) | Ulan Cabanilla | CC0-1.0 |
| Ornate mirror (`mirror-ornate`) | [ornate_mirror_01](https://polyhaven.com/a/ornate_mirror_01) | James Ray Cock | CC0-1.0 |

Materials (floors, walls) arrive in M4 from ambientCG (CC0).

## Documentation texts

`CODE_OF_CONDUCT.md`: Contributor Covenant 2.1 (CC BY 4.0).
