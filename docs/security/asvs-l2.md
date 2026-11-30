# OWASP ASVS 4.0.3 — Level 2 self-assessment (v0.1)

- Date: 2026-11-29 · Scope: HomeTwin as shipped in this repository (web, API, worker, Caddy,
  Keycloak configuration, compose files). Companion of [threat-model.md](threat-model.md).
- Method: requirement groups of each chapter checked against the code, configuration and tests.
  Every "Met" names its evidence. This is a **self-assessment by the developer**, not a
  third-party audit; an independent review before a public deployment is recommended.
- Status values: **Met**, **Partial** (what is missing is stated), **Deployment** (depends on how
  the operator runs it; documented in [operations.md](../operations.md)), **N/A**.

## Summary

| Chapter | Met | Partial | Deployment | N/A |
|---|---|---|---|---|
| V1 Architecture | 6 | 1 | 0 | 0 |
| V2 Authentication | 4 | 1 | 0 | 1 |
| V3 Session management | 6 | 0 | 0 | 0 |
| V4 Access control | 4 | 0 | 0 | 0 |
| V5 Validation, sanitisation, encoding | 6 | 0 | 0 | 0 |
| V6 Stored cryptography | 2 | 0 | 1 | 0 |
| V7 Errors and logging | 4 | 1 | 0 | 0 |
| V8 Data protection | 4 | 1 | 0 | 0 |
| V9 Communication | 1 | 0 | 2 | 0 |
| V10 Malicious code | 3 | 0 | 0 | 0 |
| V11 Business logic | 3 | 0 | 0 | 0 |
| V12 Files and resources | 5 | 0 | 0 | 0 |
| V13 API | 4 | 0 | 0 | 0 |
| V14 Configuration | 5 | 1 | 1 | 0 |
| **Total** | **57** | **5** | **4** | **1** |

Open items (Partial / Deployment) are collected at the end with their plan.

## V1 — Architecture, design and threat modelling

| Req. group | Status | Evidence |
|---|---|---|
| 1.1 Secure SDLC, threat model per milestone | Met | `docs/security/threat-model.md` (v0.1 → v0.5, one row per threat with tests) |
| 1.2 Authentication architecture (central IdP, no custom auth) | Met | OIDC with Keycloak, BFF pattern, ADR 0004; API never handles passwords |
| 1.4 Access control architecture (deny by default, enforced server side) | Met | Every use case takes the actor and checks ownership (`application/use_cases.py`); IDOR tests in each integration suite |
| 1.5 Input/output architecture (schema-validated documents) | Met | Scene schema (v2, v1 migrated on read) validated in API and browser (`packages/scene-schema`) |
| 1.6 Cryptographic architecture | Met | No home-made crypto; JWT validation via authlib with algorithm allow-list (`infrastructure/oidc.py`) |
| 1.8 Data classification | Partial | Data inventory in threat model (no PII beyond IdP subject; photos are personal data). No formal classification document |
| 1.14 Configuration architecture (segregated components, least privilege) | Met | Read-only root FS, all capabilities dropped, non-root images (`compose.prod.yaml`, Trivy job checks non-root) |

## V2 — Authentication (delegated to Keycloak)

| Req. group | Status | Evidence |
|---|---|---|
| 2.1 Password security (length ≥ 12, no composition rules, breach check) | Partial | Realm policy `length(12) and notUsername and notEmail`; **no breached-password check** (Keycloak has none built in) |
| 2.2 Anti-automation, brute force | Met | Keycloak `bruteForceProtected`, `failureFactor` 10; API auth endpoints rate-limited (20/min) |
| 2.2.3 / 2.8 MFA available | Met | Keycloak OTP / WebAuthn available to users (not enforced: operator policy) |
| 2.5 Credential recovery | N/A | Password reset disabled in the shipped realm (no mail server); operators enable it with SMTP |
| 2.7–2.9 Out-of-band and cryptographic verifiers | Met | Delegated to Keycloak |
| 2.10 Service credentials not hard-coded | Met | All secrets generated into `.env` (`scripts/init-env.mjs`), gitleaks in CI |

## V3 — Session management

| Req. group | Status | Evidence |
|---|---|---|
| 3.1 Session token never in URLs | Met | Cookie only; tokens never reach JavaScript (BFF) |
| 3.2 New random token at login, 128+ bits | Met | `secrets.token_urlsafe(32)` per login; stored server side as SHA-256 digest (`infrastructure/sessions.py`) |
| 3.3 Logout and timeouts | Met | Logout deletes the server session and calls the IdP end-session; idle 1 h, absolute 8 h (`settings.py`) |
| 3.4 Cookie attributes | Met | `__Host-` prefix, `Secure`, `HttpOnly`, `SameSite=Lax` (`routers/auth.py`) |
| 3.5 Token-based sessions | Met | ID token validated (iss, aud/azp, exp, nonce, alg allow-list), unit-tested (`test_oidc.py`) |
| 3.7 Re-authentication / termination of all sessions | Met | Account deletion revokes every session of the user (`test_account_api.py`) |

## V4 — Access control

| Req. group | Status | Evidence |
|---|---|---|
| 4.1 Enforced on a trusted service layer, deny by default | Met | `require_actor` dependency on every `/api/v1` route; ownership in use cases |
| 4.2 IDOR protection | Met | Foreign ids → 404 (no existence oracle): homes, variants, photos, jobs (integration tests) |
| 4.2.2 CSRF | Met | `X-CSRF-Token` per session on state-changing requests + Origin check + SameSite (`deps.py`, `test_account_api.py`) |
| 4.3 Administrative interfaces | Met | No admin UI in the app; Keycloak admin console on its own port, not exposed through Caddy |

## V5 — Validation, sanitisation and encoding

| Req. group | Status | Evidence |
|---|---|---|
| 5.1 Input validation (allow lists, schemas, size limits) | Met | Pydantic models with `extra="forbid"`, JSON Schema for documents, 2 MiB body limit (16 MiB on photo upload) |
| 5.2 Sanitisation (uploaded files, untrusted markup) | Met | Photos re-encoded from pixels only; no user HTML rendered; React escaping |
| 5.3 Output encoding, injection | Met | Strict CSP without `unsafe-inline` scripts; SQLAlchemy parameterised queries only |
| 5.4 Memory safety (decompression bombs) | Met | Pixel limit before decoding (`infrastructure/images.py`, `test_images.py`) |
| 5.5 Deserialisation | Met | JSON only (Celery: `accept_content=["json"]`, never pickle) |
| 5.x Untrusted data in the browser | Met | Catalogue, reconstruction results and server documents validated before use (`parseCatalog`, `parseProposals`, `validateVariant`) |

## V6 — Stored cryptography

| Req. group | Status | Evidence |
|---|---|---|
| 6.2 Approved algorithms, no custom crypto | Met | SHA-256 (session digests, model/asset pins), authlib JWT |
| 6.3 Random values | Met | `secrets` module / `crypto.randomBytes` for tokens and generated secrets |
| 6.1 / 6.4 Encryption at rest, key management | Deployment | Postgres and object-storage volumes are not encrypted by the app; operators use encrypted disks (documented) |

## V7 — Error handling and logging

| Req. group | Status | Evidence |
|---|---|---|
| 7.1 No sensitive data in logs | Met | Structured JSON logs (structlog); ids only, no tokens or bodies; worker errors stored as fixed messages (`test_unexpected_errors_fail_the_job_with_a_safe_message`) |
| 7.2 Security events logged | Met | Login, logout, account export/deletion logged with user id; Keycloak login and admin events enabled (90-day retention, no representations) |
| 7.3 Log protection, correlation | Met | Correlation id per request (`X-Request-ID`), logs to stdout for the platform's collector |
| 7.4 Error handling (generic messages, no stack traces) | Met | RFC 9457 problem+json handler; correlation id shown to users instead of details |
| 7.1.4 Log integrity / central retention | Partial | Logs go to stdout; tamper-evident storage is the operator's log platform (not shipped) |

## V8 — Data protection

| Req. group | Status | Evidence |
|---|---|---|
| 8.1 Server-side protection, caches | Met | `Cache-Control: no-store` on HTML, session, auth and export responses |
| 8.2 Client-side (no sensitive data in storage) | Met | No tokens or personal data in localStorage; session cookie HttpOnly |
| 8.3 Sensitive private data: minimisation | Met | No profile PII stored (issuer + subject only); EXIF/GPS stripped from photos |
| 8.3 Data subject rights (access, portability, erasure) | Met | `GET /api/v1/account/export` (ZIP with JSON + photos), `DELETE /api/v1/account` (all rows, objects, sessions) |
| 8.3.8 Retention | Partial | Configurable photo retention (`PHOTO_RETENTION_DAYS`, sweep every 6 h); **default 0 = keep** until the user deletes. Default confirmed by the product owner (2026-11-29); operators set a period |

## V9 — Communication

| Req. group | Status | Evidence |
|---|---|---|
| 9.1 TLS for all client traffic, HSTS | Deployment | The shipped stack is HTTP on localhost; operators terminate TLS in front and enable the prepared HSTS header (documented) |
| 9.2 Server-to-server TLS | Deployment | Internal compose network is plain HTTP/Redis/Postgres; across hosts operators enable TLS (documented) |
| 9.1.3 No mixed content, secure cookies | Met | `Secure` cookies, CSP `default-src 'self'` |

## V10 — Malicious code

| Req. group | Status | Evidence |
|---|---|---|
| 10.2 No backdoors, time bombs, phone-home | Met | No telemetry; external fetches only at build time from pinned URLs |
| 10.3 Integrity of dependencies and downloads | Met | Lockfiles (pnpm, uv), SHA-256 pins for models, catalogue and textures; images pinned by digest |
| 10.3.2 Signed releases | Met | Release workflow signs images keylessly (cosign) and attaches CycloneDX SBOMs |

## V11 — Business logic

| Req. group | Status | Evidence |
|---|---|---|
| 11.1.1 Sequential flows, state machines | Met | Optimistic concurrency (ETag/If-Match) on documents; job state machine owned by the worker |
| 11.1.4 Anti-automation, quotas | Met | Rate limits (300/min, 20/min auth), 60 photos per home, 2 active jobs per home, 50 variants per home |
| 11.1.x Irreversible actions confirmed | Met | Account deletion needs an exact confirmation phrase (API) and a typed word (UI) |

## V12 — Files and resources

| Req. group | Status | Evidence |
|---|---|---|
| 12.1 Upload limits | Met | 15 MB per file, 40 MP pixel limit, 60 per home |
| 12.2 File integrity (type from content) | Met | Magic bytes, `verify()` + full decode, re-encode |
| 12.3 Path traversal, file execution | Met | Random storage keys; no user-controlled paths; texture paths validated (`materials/*.webp`) |
| 12.4 Storage outside web root, private bucket | Met | Private bucket, presigned URLs ≤ 300 s after authorisation |
| 12.6 SSRF | Met | No user-supplied URLs are fetched; OIDC discovery issuer pinned |

## V13 — API and web services

| Req. group | Status | Evidence |
|---|---|---|
| 13.1 Generic API security (auth on every route, no sensitive data in URLs) | Met | `require_actor`; ids only in paths |
| 13.2 RESTful: methods, content types, CSRF | Met | JSON bodies with schema; state changes need CSRF; ZAP API scan clean |
| 13.2.6 Request size limits | Met | Body size middleware |
| 13.x OpenAPI not exposed in production | Met | `/api/openapi.json` returns 404 with `HOMETWIN_ENVIRONMENT=production` |

## V14 — Configuration

| Req. group | Status | Evidence |
|---|---|---|
| 14.1 Reproducible, hardened builds | Met | Multi-stage images, non-root, read-only, digest-pinned bases |
| 14.2 Dependencies: inventory, vulnerability scanning | Met | `make audit` (pnpm audit, pip-audit), Trivy image scan, CodeQL, SBOMs (`make sbom`, release workflow) |
| 14.3 No debug in production | Met | Keycloak in production mode in `compose.prod.yaml`; no OpenAPI/docs, no server header |
| 14.4 HTTP security headers | Met | CSP (nonce), X-Content-Type-Options, Referrer-Policy, X-Frame-Options, COOP, COEP (credentialless), CORP, Permissions-Policy (`infra/docker/Caddyfile`); ZAP baseline clean |
| 14.4.5 HSTS | Deployment | Prepared in the Caddyfile, enabled with TLS |
| 14.5 Origin/host validation | Met | Origin check on state-changing requests; CORS same-origin by default |
| 14.2.x Third-party JS integrity | Partial | No third-party scripts at runtime (all bundled); SRI not applicable to same-origin bundles. Keycloak's own pages are outside our CSP |

## Open items and plan

| Item | Plan |
|---|---|
| Breached-password check (2.1.7) | Keycloak extension or IdP policy; operator decision |
| Formal data classification (1.8) | Short data-classification note before v0.2 |
| Photo retention period (8.3.8) | Default "keep" confirmed by the owner; each operator sets `PHOTO_RETENTION_DAYS` per its privacy notice |
| TLS, HSTS, encrypted volumes (9.x, 6.x, 14.4.5) | Deployment guide in `docs/operations.md`; checked by the operator |
| Central, tamper-evident logs (7.1.4) | Operator's log platform |
| Independent review | Before any public deployment |
