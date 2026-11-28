# @hometwin/scene-schema

Source of truth for the HomeTwin scene document: `schema/scene.v1.schema.json`
(JSON Schema 2020-12). See [ADR 0002](../../docs/adr/0002-scene-schema-single-source.md).

Generated (committed, never edited by hand):

- `src/generated/types.v1.ts` — TypeScript types (json-schema-to-typescript)
- `src/generated/validators.v1.js` — Ajv standalone validators (no runtime `eval`, CSP-safe)
- `python/src/hometwin_scene_schema/generated/models_v1.py` — Pydantic v2 models (datamodel-code-generator)

Hand-written and mirrored in both languages: `integrity` (references, uniqueness, geometry
invariants) and `migrations` (stepwise upgrade to the current version). Both suites run against
the shared `fixtures/` (rebuild with `node fixtures/build-fixtures.mjs`).

Regenerate everything with `make codegen` from the repo root.
