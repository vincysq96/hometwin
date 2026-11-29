# M5 report — Hardening and release v0.1

Date: 2026-11-29 · Status: **release candidate, verified locally**: every M5 item of the brief is
done and verified on this machine. The release itself (tag, signed images, SBOMs attached by the
release workflow) needs a git remote and your go-ahead (see "Releasing"). M4 was accepted on
2026-11-29.

## What was built

| Brief item | Delivered |
|---|---|
| ASVS L2 review | [asvs-l2.md](../security/asvs-l2.md): all 14 chapters, each requirement group with status and evidence (file or test). 57 met, 5 partial, 4 operator responsibilities (TLS, encrypted volumes, HSTS), 1 not applicable. Self-assessment, not a third-party audit |
| Penetration test (ZAP in CI) | `make zap`: ZAP 2.17.1 baseline + API scan (from the OpenAPI spec) against the production-like stack, image pinned by digest, in the CI e2e job, failing on any unjustified warning. Fixes it drove: COEP/CORP headers; 404 for `/.env`, `/.git/…`, missing assets and file-like paths (they returned the app shell); `/api` routed to the API |
| Performance | Probe now records the renderer and warms up after the camera switch. Measured on the reference laptop's GPU: **60 fps** (display cap) for 6 rooms and 80 pieces |
| Accessibility audit | [accessibility.md](../accessibility.md): axe WCAG 2.2 AA on every page and dialog in light **and dark** schemes (0 violations), keyboard-only flow, reflow at 320 px, page language. Screen readers not tested |
| Documentation | [User guide](../user-guide.md), [operations guide](../operations.md) (install, TLS/HSTS, configuration, backups/restore, upgrades with signature check, GDPR operations, scaling, security checks), ASVS, accessibility statement, ADR 0016, threat model v1.0 |
| Release with SBOM | `make sbom` (Syft 1.57.2, pinned): CycloneDX 1.7 for the source tree (568 npm, 152 PyPI packages) and each image, plus the npm licence report. Release workflow (since M0): release-please, images signed with cosign, SBOMs attached. First release pinned to **v0.1.0** |
| Open since M1–M4 | **Account export and deletion** (API + "Your data" on the home page); **Keycloak production mode**; **photo retention** (configurable sweep); **GPU frame rate** (measured) |

## Releasing (needs you)

- **No git remote exists**, so CI, the security workflows and the release workflow have never run
  on GitHub. Everything above was run locally with the same commands CI uses.
- To release: add a remote, push, let CI pass, merge the release-please PR. That tags v0.1.0,
  builds, signs and publishes the images with their SBOMs.
- **M2–M5 are still uncommitted** in the working tree.
- Remote added on 2026-11-29: a private GitHub repo. With a private repo, CodeQL is skipped (it
  needs paid Advanced Security) and the heavy jobs (e2e + ZAP, catalogue, image scans) skip pull
  requests to stay within the 2,000 free minutes; they still run on `main` and on demand.

## Verification actually performed (Windows 11, i5-1135G7, Iris Xe, Docker Desktop)

| Check | Result |
|---|---|
| API (unit + Testcontainers: Postgres, Valkey, SeaweedFS) | 113 passed, coverage 92 % (new: account export/erasure, incl. real object deletion and session revocation) |
| Worker (unit + real Postgres/SeaweedFS + real models) | 53 passed, coverage 95 % (new: retention sweep on real infrastructure) |
| scene-schema Python / TS, catalogue, editor-core | 39 / 37 / 31 / 76 passed |
| Web unit | 120 passed, 95.7 % lines / 86.4 % branches (new: "Your data") |
| Lint, format, tsc strict, mypy strict, ruff, compose-volume check, codegen drift | clean, no drift |
| Dependency audit | `pnpm audit --prod`: no known vulnerabilities; `pip-audit` on 443 locked packages: no known vulnerabilities. Bug found: `make audit` had always failed on our own workspace packages (never noticed because CI never ran); now audits the hashed lock export |
| Licences (from SBOMs) | images: only psycopg (LGPL-3.0, documented since M2) is copyleft; 188 production npm packages all permissive (MIT, Apache-2.0, BSD, ISC, BlueOak, 0BSD) |
| E2E dev stack | 13 passed (new: accessibility ×4) |
| E2E production-like stack (Keycloak in production mode, new headers) | 13 passed |
| OWASP ZAP baseline | 0 failures, 0 warnings, 65 checks passed, 3 justified ignores (`.zap/rules.tsv`) |
| OWASP ZAP API scan | 279 URLs, 0 failures, 0 warnings, 119 checks passed, 1 justified ignore; the per-client rate limit answered the scan's bursts with 429 |
| GPU performance probe | 3 runs: 60.0–60.1 fps steady (warm-up 44–60), editor ready in 0.9 s, all models in 3.4–4.1 s. First-ever run: 7.1 fps over the first 3 s (cold shader cache) |

## Quality in numbers (unchanged models, reported for the release)

| Area | Held-out result | Target | Status |
|---|---|---|---|
| Room size from photos (M2) | mean error 16–27 %, median 10–14 % | mean ≤ 15 % | not met, accepted |
| Furniture from photos (M3, real pipeline) | precision 0.71, recall 0.71, median position 0.47 m | ≥ 0.65 / ≥ 0.65 / ≤ 0.6 m | met |
| Furniture category (M3, exact) | 58 % | ≥ 60 % | not met, accepted |
| Style coverage (M4) | 54–82 % of catalogue models restylable | — | reported |
| Frame rate, 6 rooms / 80 pieces (M5, Iris Xe) | 60 fps | 60 fps | met |

## Decision (taken 2026-11-29: keep by default)

**Photo retention default.** I made the mechanism configurable and left the default at
"keep" (`PHOTO_RETENTION_DAYS=0`), because automatic deletion of users' photos cannot be undone
and the right period depends on each operator's privacy notice. The product owner confirmed **keep by
default** on 2026-11-29; operators set a period to match their privacy notice.

## Known limitations

- Screen readers not tested by a person; ASVS is a self-assessment; CI never run on GitHub.
- The camera-mode switch remounts the 3D view (a short stall while textures re-upload).
- Breached-password checks are not available in the shipped Keycloak realm; MFA available but not
  enforced.
- Carried over: M2 and M3 accuracy targets (accepted), 2D plan without finishes, per-surface
  finish picker, polling instead of SSE in the photo panel, KTX2 textures.

## Technical debt

| Item | Plan |
|---|---|
| Canvas remount on camera switch | Keep one canvas, swap controls |
| `make` targets assume Linux for Docker networking (ZAP) | Documented `ZAP_NET`/`ZAP_TARGET` overrides for Docker Desktop |
| Full Chromium blocked on the reference laptop (application control) | GPU probe runs through headless Edge (`PERF_GPU=1 PERF_CHANNEL=msedge`) |
| Screen-reader pass | Before a public release |

## Decisions (ADRs)

[0016](../adr/0016-release-hardening.md) (new): account data rights, retention default off,
Keycloak production mode, COEP credentialless + CORP, ZAP gate in CI, SBOMs, v0.1.0.
