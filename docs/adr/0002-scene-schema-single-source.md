# 0002 — Scene schema: JSON Schema as the single source of truth

- Status: accepted
- Date: 2026-11-28

## Context and problem statement

The scene document (geometry + variant layout) is validated in the browser (editor, import) and on
the server (persistence, AI pipeline output). The brief requires one source generating both
"JSON Schema/Zod" and Pydantic, plus versioned migrations.

## Considered options

1. **JSON Schema 2020-12 files** as source → TS types (json-schema-to-typescript), Ajv standalone
   validators, Pydantic v2 models (datamodel-code-generator).
2. Zod as source → `z.toJSONSchema()` → Pydantic.
3. Pydantic as source → JSON Schema → TS.

## Decision outcome

Option 1, because:

- Language-neutral and reviewable; one file per schema version (`scene.v1.schema.json`), which is
  what migrations need.
- **CSP**: Ajv normally compiles validators with `new Function` (needs `'unsafe-eval'`). Standalone
  code generation produces plain JS at build time, so the strict CSP holds. Zod would also work
  without eval, but would not be the source for Python.
- **Identical semantics in both runtimes**: the Python side validates structure with `jsonschema`
  against the very same file before building Pydantic models (Pydantic alone accepts e.g. `null`
  for optional fields, JSON Schema does not). Both suites run on shared fixtures
  (`packages/scene-schema/fixtures/`), including 15 invalid cases with the expected error code.

Semantic invariants JSON Schema cannot express (unique ids, references between walls/openings/
rooms/furniture, openings inside their wall) live in hand-written `integrity` modules mirrored in
TS and Python, tested against the same fixtures.

Migrations: `migrateToLatest` / `migrate_to_latest` apply pure step functions N→N+1; documents
newer than the code are rejected. The registry is empty while only v1 exists (the mechanism is
tested with an injected chain).

### Consequences

- Generated files are committed; `make codegen-check` fails CI on drift.
- Ajv's "ESM" output still `require()`s one runtime helper (ajv#2209): codegen inlines it and
  fails if any `require` remains (found by the e2e test in the browser).
- Zod is not used; form validation in the web app relies on native constraints for now.
