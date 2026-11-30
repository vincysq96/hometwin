# HomeTwin threat model (STRIDE)

- Version: 1.0 (release v0.1, end of M5) — updated at every milestone
- Scope: M0–M4 system (auth, homes, geometry and variant documents, furniture and material catalogue,
  styles, editor, comparison and client-side export, photo upload, reconstruction jobs and worker
  including furniture detection, storage, web).
- Reference standards: OWASP ASVS 4.0.3 level 2, OWASP Top 10 2021.

## Assets

| Asset | Sensitivity |
|---|---|
| Home photos *(M2)* | High — reveal layout, valuables, location (EXIF GPS), people |
| Home geometry / layouts | Medium — floor plan of a private dwelling |
| Identity link (issuer + subject), sessions | High — account takeover |
| OIDC client secret, DB/S3 credentials | Critical |
| Audit/operational logs | Medium (must contain no personal data) |

## Trust boundaries and data flows

```mermaid
flowchart LR
  B[Browser] -- HTTPS, cookie --> P[Caddy / Vite proxy]
  P -- /api --> A[API]
  B -- redirect --> K[Keycloak]
  A -- back-channel token/JWKS --> K
  A --> DB[(PostgreSQL)]
  A --> V[(Valkey: sessions, rate limits, queue)]
  A -- presign --> S[(S3 / SeaweedFS)]
  B -- presigned GET/PUT --> S
  W[Worker] --> V
  W --> DB
  W --> S
```

Boundaries: internet ↔ proxy; proxy ↔ internal network; API ↔ identity provider; browser ↔ object
storage (presigned URLs only).

## STRIDE analysis

| # | Threat | Category | Mitigation (status) | Verified by |
|---|---|---|---|---|
| S1 | Forged or replayed id_token | Spoofing | Signature via JWKS, alg allow-list (no `none`/HS*), iss/aud/azp/exp/iat/nonce checks, one-time state (✅) | `tests/unit/test_oidc.py` |
| S2 | Login CSRF / state fixation | Spoofing | Random state + nonce, single-use (GETDEL), PKCE S256 (✅) | `test_callback_rejects_replayed_or_forged_state`, `..._wrong_nonce` |
| S3 | Session theft via XSS | Spoofing | Tokens never in browser; HttpOnly `__Host-` cookie; strict CSP without `unsafe-inline`/`unsafe-eval`; M1 adds only `'wasm-unsafe-eval'` (WebAssembly compilation for the meshopt decoder, not JS eval) and `connect-src blob:` (textures unpacked by the glTF loader) (✅) | e2e asserts cookie invisible to JS; e2e on prod CSP |
| S4 | Stolen cookie reused after logout | Spoofing | Server-side session deletion; idle 1 h / absolute 8 h (✅) | `test_stolen_cookie_is_useless_after_logout` |
| S5 | Credential stuffing at IdP | Spoofing | Keycloak brute-force protection, password policy ≥12 (✅ dev realm) | realm config |
| T1 | Cross-site request forgery | Tampering | Session-bound CSRF token header + Origin allow-list + SameSite=Lax (✅) | `test_csrf_and_origin_protection` |
| T2 | Lost update between tabs/devices | Tampering | Optimistic concurrency (ETag/If-Match, 412/428) (✅) | `test_home_crud_with_optimistic_concurrency` |
| T3 | Malformed/hostile scene documents | Tampering | Server migrates (v1 → v2) then validates every geometry/layout with the shared JSON Schema (bounds incl. ≤ 16 ceiling planes, ≤ 200 beams and ≤ 50 skylights per room, ≤ 50 stairs and voids per floor, 2–40 risers; `additionalProperties: false`) + integrity checks (unique ids, stairs to an existing higher floor); the client validates server documents too (✅) | `test_invalid_documents_are_rejected_with_issue_codes`, `loadScene` tests |
| T6 | Lost update between tabs on scene documents | Tampering | ETag/If-Match on geometry and variants; the editor enters an explicit conflict state (reload theirs / overwrite mine) (✅) | `test_geometry_conflicts_and_variant_repair`, editor conflict test |
| T7 | Tampered or substituted 3D assets (supply chain) | Tampering | Catalogue sources pinned by SHA-256 in a lockfile; build aborts on mismatch; licence allow-list (CC0 only); Khronos validation; measured vs published dimensions (✅) | `packages/catalog` tests, `make catalog` |
| T8 | Path traversal via catalogue/thumbnail paths | Tampering | `parseCatalog` and `thumbnailParams` accept only `<id>/<file>.glb` patterns (✅) | unit tests |
| T4 | Malicious upload (polyglot, decompression bomb, EXIF payloads) | Tampering | 16 MiB body limit on the upload route (15 MB file), 60 photos per home; type from magic bytes (JPEG/PNG/WebP only, client MIME and name ignored); 40 MP pixel limit checked before decoding; `verify()` then full decode; **re-encoded** as a new JPEG (only pixels survive, so polyglots and trailing payloads are dropped); random storage key; optional ClamAV via clamd INSTREAM that fails closed (✅) | `tests/unit/test_images.py` (polyglot, bomb, wrong types, fake clamd), `test_photos_api.py` |
| T9 | Tampered or substituted ML model (supply chain) | Tampering | Models pinned by URL + SHA-256 in `models.lock.json`; verified at download and on every load; downloaded at image build, root-owned and read-only at runtime; licence recorded per model (✅) | `test_ensure_model_verifies_checksums`, `test_lock_is_package_data_and_complete` |
| T11 | Tampered catalogue textures, styles or catalog.json | Tampering | Textures pinned by URL + SHA-256 in `catalog.lock.json`, verified at build; re-encoded to WebP by sharp (only pixels survive); styles and materials validated at build (`validateStyles`, `validateMaterialSources`) and again in the browser (`parseCatalog`: id/colour patterns, texture paths limited to `materials/*.webp`, CC0 only); styles are data, never code (✅) | `catalog.test.ts` (materials and styles, parseCatalog rejections) |
| T10 | Forged reconstruction results reaching the plan | Tampering | Only the worker writes results; the web validates every result (`parseProposals`: bounded numbers, known sources) and the user confirms/corrects before it becomes an undoable plan command (✅). M3: detected furniture is validated too (category pattern, bounded position/size/rotation) and only pieces the user ticks are added, each with a catalogue model the user can change; the worker never chooses catalogue files (✅) | `PhotosPanel.test.tsx` (`validates furniture`) |
| T5 | Supply-chain compromise | Tampering | Lockfiles, pnpm script blocking, actions pinned by SHA, images by digest, Renovate with 7-day minimum age, Trivy, CodeQL, pip-audit/pnpm audit, signed images + SBOM (✅ defined; CI not yet run on GitHub) | workflows |
| R1 | Actions not attributable | Repudiation | Structured logs with correlation id and internal user id for auth events (✅ basic) | logs |
| I1 | IDOR: reading another user's home | Info disclosure | Ownership in every query; foreign ids → 404 identical to missing (✅) | `test_no_idor_between_users` |
| I8 | IDOR on geometry/variants, incl. copying a foreign layout via `copyFrom` | Info disclosure | Variant queries join the home owner; `copyFrom` must belong to the same home (✅) | `test_no_idor_on_geometry_and_variants` |
| I2 | Photo exposure via public bucket | Info disclosure | Private bucket; photo list returns presigned GET URLs (≤ 300 s) only after the ownership check; keys are random UUIDs (✅) | `test_photos_api.py` |
| I3 | EXIF GPS leak | Info disclosure | All metadata stripped at ingestion by re-encoding (EXIF, XMP, ICC, GPS); orientation applied first; only the focal length (35 mm equiv.) is kept, as a DB column (✅) | `test_metadata_is_stripped_and_focal_kept`, `test_orientation_is_applied_before_stripping` |
| I9 | IDOR on photos and reconstruction jobs | Info disclosure | Photo and job queries join the home owner; photos referenced by a job must belong to that home; foreign ids → 404 (✅) | `test_photos_api.py`, `test_reconstructions_api.py` |
| I10 | Internal errors leaking through job results | Info disclosure | Unexpected worker errors store a fixed message ("Reconstruction failed (internal error)"); details only in worker logs (✅) | `test_unexpected_errors_fail_the_job_with_a_safe_message` |
| I11 | Data leaving through exports | Info disclosure | PNG and GLB are produced in the browser and offered as downloads; no server endpoint, no upload, no third party. The GLB carries only the variant name, style id and catalogue credits (no user id, e-mail or home address) (✅) | `export.test.ts`, `styles.spec.ts` (GLB metadata) |
| I12 | Data kept longer than needed / not erasable | Info disclosure | Self-service export (ZIP) and erasure (rows, objects, sessions) of the account; configurable photo retention sweep (objects before rows); retention default left to the operator (ADR 0016) (✅) | `test_account.py`, `test_account_api.py`, `test_retention.py`, `test_retention_sweep_on_real_infrastructure` |
| I13 | Information disclosure through the web server (dotfiles, SPA fallback, missing headers) | Info disclosure | Caddy: 404 for hidden files, missing assets and file-like paths; COOP/COEP/CORP added; ZAP baseline and API scan clean in CI with justified ignores (✅) | `make zap`, `.zap/rules.tsv` |
| I4 | PII in logs | Info disclosure | No IP/UA/query/tokens logged; redaction processor; uvicorn access log off (✅) | code review |
| I5 | Secrets in repo or images | Info disclosure | `.env` generated locally, gitleaks pre-commit + CI, `.dockerignore` excludes `.env` (✅) | gitleaks run (0 findings) |
| I6 | Error details leak internals | Info disclosure | RFC 9457 generic 500 with correlation id only; docs/OpenAPI disabled in production (✅) | tests |
| I7 | Prompt injection via user text into LLM *(M2)* | Info disclosure / Tampering | Text treated as data; output constrained to JSON Schema and validated; no tool access (⏳ M2) | — |
| D1 | Request flooding / brute force on auth | DoS | Valkey-backed rate limits (auth 20/min, API 300/min per client) (✅) | `test_rate_limit_on_auth_endpoints` |
| D2 | Oversized documents | DoS | ASGI body limit (2 MiB default) that also counts streamed chunks → 413; schema `maxItems`/bounds; max 50 variants per home (✅) | `test_request_body_limit`, `test_variant_limit` |
| D4 | Untrusted text input to the room parser (ReDoS, huge input) | DoS | 5,000-character cap; simple regexes; prompt-injection text is plain data (✅) | parser tests |
| D3 | Runaway ML jobs | DoS | Celery hard/soft time limits (900/840 s), prefetch 1, late ack, max 4 retries with backoff for transient errors only; max 2 active jobs per home, ≤ 4 photos per room (✅) | worker config test, `test_reconstructions_api.py` |
| D6 | Expensive furniture detection (≈ 6–9 s CPU per photo) | DoS | Opt-in per room (`detectFurniture`), same quotas as stage 3 (2 active jobs per home, ≤ 4 photos per room), same Celery time limits; model loaded once per worker process, lazily (✅) | `test_furniture_is_skipped_without_the_flag_or_without_geometry`, `test_lazy_detector_loads_the_model_once` |
| D5 | Long-lived SSE connections | DoS | Job event stream ends after 600 s or at a terminal state, keep-alive comments, per-client API rate limit applies to opening streams (✅) | `test_reconstructions_api.py` |
| E1 | Container breakout / lateral movement | Elevation | Non-root (uid 10001), read-only rootfs, `cap_drop: ALL`, `no-new-privileges`, minimal images (✅ prod overlay) | e2e on prod stack |
| E2 | Broker deserialisation RCE | Elevation | Celery JSON only, pickle disabled (✅) | `test_security_and_reliability_config` |
| E3 | Open redirect after login | Elevation | `returnTo` limited to same-origin relative paths (✅) | `test_safe_return_to`, `test_login_sets_hardened_cookie` |

## Residual risks / open items

0. (M1) Catalogue binaries are fetched from Poly Haven at build time; the upstream CDN is a build dependency (mitigated by the CI cache keyed on the lockfile).

1. (Closed in M5) Keycloak runs in production mode (`start`) in `compose.prod.yaml`; the dev stack keeps
   `start-dev`. Deployment guide: `docs/operations.md` (TLS in front, admin console not public).
2. HSTS and TLS termination are deployment concerns (Caddy can do automatic HTTPS); off locally.
3. Valkey has no authentication/TLS inside the compose network (private network, not exposed).
   Add `requirepass`/ACL for multi-host deployments.
4. (Closed in M5) Account export/deletion implemented (ADR 0016). Previously: not implemented yet; `SessionStore.delete_all_for_user` and
   cascading FKs are in place for it. Deleting a home now deletes its photos from object storage
   too (M2). Full account export/erasure: M5.
6. (M2) ClamAV is optional and off by default (`HOMETWIN_CLAMAV_HOST` unset); re-encoding is the
   primary control. Photos are not encrypted at rest beyond what the storage volume provides.
7. (M2, updated M5) Uploaded photos are kept until the user deletes them, the home or the account,
   unless the operator sets `PHOTO_RETENTION_DAYS` (default 0 = keep; the period is an operator
   decision, ADR 0016).
5. CI has not yet executed on GitHub; local equivalents were run (see M0 report).
