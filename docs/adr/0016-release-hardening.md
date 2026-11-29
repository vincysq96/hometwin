# 0016 — Release hardening for v0.1: data rights, retention, headers, scanning

- Status: accepted
- Date: 2026-11-29

## Context

M5 asks for an ASVS L2 review, a baseline penetration test (OWASP ZAP in CI), performance work,
an accessibility audit, documentation and a release with SBOMs. Open since earlier milestones:
account export/deletion, Keycloak production mode, photo retention, GPU frame rate.

## Decisions

1. **Account export and erasure in the app.** `GET /api/v1/account/export` returns a ZIP
   (`account.json` + `photos/`); `DELETE /api/v1/account` deletes the user row (FK cascades remove
   homes, variants, photos, jobs), then the stored objects, then all sessions. The API requires the
   exact phrase `delete my account`; the UI asks the user to type a word in their language. The
   identity at the IdP is not ours: Keycloak's admin console or its "Delete Account" action.
2. **Photo retention is configurable and off by default** (`PHOTO_RETENTION_DAYS=0`). Deleting
   users' photos automatically cannot be undone and the right period depends on each operator's
   privacy notice, so the safe default is to keep them until the user deletes them (confirmed by the
   product owner, 2026-11-29). The sweep runs
   in the worker every 6 hours (embedded Celery beat), deleting objects before rows.
3. **Keycloak in production mode** (`start`) in the production-like stack, behind the proxy
   (`KC_PROXY_HEADERS=xforwarded`), login and admin events enabled for 90 days (no
   representations, which may contain secrets).
4. **Cross-origin isolation headers**: `Cross-Origin-Embedder-Policy: credentialless` (not
   `require-corp`, which would block presigned photo URLs on the storage origin) and
   `Cross-Origin-Resource-Policy: same-origin`. Caddy returns 404 for hidden files, missing assets
   and file-like paths instead of the app shell.
5. **ZAP baseline + API scan in CI** (`make zap`) against the production-like stack, image pinned
   by digest, failing on any warning not listed with a justification in `.zap/rules.tsv`.
6. **SBOMs**: `make sbom` (Syft, pinned) for the source tree and the three images, plus the npm
   licence report; the release workflow (M0) attaches image SBOMs and signs images.
7. **First release is v0.1.0** (`release-as` in the release-please config), as named by the brief.

## Consequences

- Users can exercise access, portability and erasure without an administrator.
- Operators must decide the retention period; the default keeps data.
- Any new ZAP warning breaks CI until fixed or justified in review.
- The ASVS self-assessment (`docs/security/asvs-l2.md`) is not a third-party audit.
