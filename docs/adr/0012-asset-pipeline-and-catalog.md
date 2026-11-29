# 0012 — 3D asset pipeline and furniture catalogue

- Status: accepted
- Date: 2026-11-29

## Context

The catalogue must use CC0 (or equivalent) sources only, with metadata (category, real dimensions,
style, licence, author, source), compressed glTF/GLB, LODs, automatic thumbnails and validation in
CI.

## Considered sources

| Source | Licence | Automation | Notes |
|---|---|---|---|
| **Poly Haven** | CC0 | Public JSON API, stable file URLs | Photoscanned, real-world scale and dimensions |
| Kenney | CC0 | No API; site returns 403 to scripts | Low-poly, stylised |
| ambientCG | CC0 | API | Considered for materials; M4 used Poly Haven textures instead (ADR 0015) |

## Decision

- Source: **Poly Haven** models (1k textures). The repository contains only
  `packages/catalog/catalog.sources.json` (which assets, category, style tags, front orientation)
  and `catalog.lock.json` (URL + SHA-256 of every downloaded file). Binaries are build outputs, not
  source; `make catalog` fetches and verifies them (a checksum mismatch aborts the build).
- Pipeline (`packages/catalog/scripts/build.mjs`, glTF-Transform, MIT): read glTF → dedup, prune,
  weld → re-centre so the bounding-box bottom centre is the origin and the asset faces +Z →
  textures resized to ≤ 1024 px and re-encoded as **WebP** (`EXT_texture_webp`, via sharp) →
  meshopt geometry compression (`EXT_meshopt_compression`) → `lod0.glb`; a simplified copy
  (meshoptimizer simplifier, ratio 0.25) → `lod1.glb`.
- Metadata: dimensions are **measured** from the processed geometry and checked against Poly
  Haven's published dimensions (tolerance 3 %); licence, authors and source URL come from the API
  and are written to `catalog.json`, which the web app loads.
- Validation: every output GLB passes the Khronos glTF-Validator (no errors) in the build and in CI.
- Thumbnails: rendered by a dedicated page of the web app (`/thumbnail`) driven by Playwright, so
  they use the exact same renderer as the editor.

**Deviation from the brief: WebP instead of KTX2.** KTX2/Basis encoding needs the native
`toktx` (KTX-Software) binary, not available as a portable npm package. WebP cuts texture size
similarly on disk; KTX2 also reduces GPU memory and will be added when the CI image ships
KTX-Software (tracked as debt).

## Consequences

- Fresh setups need network access once (cached afterwards; CI caches by lockfile hash).
- The editor never blocks on assets: every item renders as a dimensioned box until its GLB loads.
