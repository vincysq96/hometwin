# HomeTwin threat model (STRIDE)

- Version: 0.2 (end of M1) — updated at every milestone
- Scope: M0 + M1 system (auth, homes, geometry and variant documents, furniture catalogue, editor, worker skeleton, storage, web). Rows marked *(M2)* are
  anticipated for photo upload and reconstruction and must be closed before M2 ships.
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
| T3 | Malformed/hostile scene documents | Tampering | Server migrates then validates every geometry/layout with the shared JSON Schema (bounds, `additionalProperties: false`) + integrity checks; the client validates server documents too (✅) | `test_invalid_documents_are_rejected_with_issue_codes`, `loadScene` tests |
| T6 | Lost update between tabs on scene documents | Tampering | ETag/If-Match on geometry and variants; the editor enters an explicit conflict state (reload theirs / overwrite mine) (✅) | `test_geometry_conflicts_and_variant_repair`, editor conflict test |
| T7 | Tampered or substituted 3D assets (supply chain) | Tampering | Catalogue sources pinned by SHA-256 in a lockfile; build aborts on mismatch; licence allow-list (CC0 only); Khronos validation; measured vs published dimensions (✅) | `packages/catalog` tests, `make catalog` |
| T8 | Path traversal via catalogue/thumbnail paths | Tampering | `parseCatalog` and `thumbnailParams` accept only `<id>/<file>.glb` patterns (✅) | unit tests |
| T4 | Malicious upload (polyglot, decompression bomb, EXIF payloads) *(M2)* | Tampering | Size/count limits, magic bytes, server-side re-encode, metadata strip, pixel limit, optional ClamAV (⏳ M2) | — |
| T5 | Supply-chain compromise | Tampering | Lockfiles, pnpm script blocking, actions pinned by SHA, images by digest, Renovate with 7-day minimum age, Trivy, CodeQL, pip-audit/pnpm audit, signed images + SBOM (✅ defined; CI not yet run on GitHub) | workflows |
| R1 | Actions not attributable | Repudiation | Structured logs with correlation id and internal user id for auth events (✅ basic) | logs |
| I1 | IDOR: reading another user's home | Info disclosure | Ownership in every query; foreign ids → 404 identical to missing (✅) | `test_no_idor_between_users` |
| I8 | IDOR on geometry/variants, incl. copying a foreign layout via `copyFrom` | Info disclosure | Variant queries join the home owner; `copyFrom` must belong to the same home (✅) | `test_no_idor_on_geometry_and_variants` |
| I2 | Photo exposure via public bucket *(M2)* | Info disclosure | Private bucket, presigned URLs ≤ 300 s issued after authz (✅ adapter; ⏳ usage) | — |
| I3 | EXIF GPS leak *(M2)* | Info disclosure | Strip all metadata at ingestion (⏳ M2) | — |
| I4 | PII in logs | Info disclosure | No IP/UA/query/tokens logged; redaction processor; uvicorn access log off (✅) | code review |
| I5 | Secrets in repo or images | Info disclosure | `.env` generated locally, gitleaks pre-commit + CI, `.dockerignore` excludes `.env` (✅) | gitleaks run (0 findings) |
| I6 | Error details leak internals | Info disclosure | RFC 9457 generic 500 with correlation id only; docs/OpenAPI disabled in production (✅) | tests |
| I7 | Prompt injection via user text into LLM *(M2)* | Info disclosure / Tampering | Text treated as data; output constrained to JSON Schema and validated; no tool access (⏳ M2) | — |
| D1 | Request flooding / brute force on auth | DoS | Valkey-backed rate limits (auth 20/min, API 300/min per client) (✅) | `test_rate_limit_on_auth_endpoints` |
| D2 | Oversized documents | DoS | ASGI body limit (2 MiB default) that also counts streamed chunks → 413; schema `maxItems`/bounds; max 50 variants per home (✅) | `test_request_body_limit`, `test_variant_limit` |
| D4 | Untrusted text input to the room parser (ReDoS, huge input) | DoS | 5,000-character cap; simple regexes; prompt-injection text is plain data (✅) | parser tests |
| D3 | Runaway ML jobs *(M2)* | DoS | Celery hard/soft time limits, prefetch 1, per-user job quota (⏳ quota M2) | worker config test |
| E1 | Container breakout / lateral movement | Elevation | Non-root (uid 10001), read-only rootfs, `cap_drop: ALL`, `no-new-privileges`, minimal images (✅ prod overlay) | e2e on prod stack |
| E2 | Broker deserialisation RCE | Elevation | Celery JSON only, pickle disabled (✅) | `test_security_and_reliability_config` |
| E3 | Open redirect after login | Elevation | `returnTo` limited to same-origin relative paths (✅) | `test_safe_return_to`, `test_login_sets_hardened_cookie` |

## Residual risks / open items

0. (M1) Catalogue binaries are fetched from Poly Haven at build time; the upstream CDN is a build dependency (mitigated by the CI cache keyed on the lockfile).

1. Keycloak runs in dev mode in both compose files; production deployment guide needed (M5).
2. HSTS and TLS termination are deployment concerns (Caddy can do automatic HTTPS); off locally.
3. Valkey has no authentication/TLS inside the compose network (private network, not exposed).
   Add `requirepass`/ACL for multi-host deployments.
4. Account export/deletion (GDPR) not implemented yet; `SessionStore.delete_all_for_user` and
   cascading FKs are in place for it (M1/M2).
5. CI has not yet executed on GitHub; local equivalents were run (see M0 report).
