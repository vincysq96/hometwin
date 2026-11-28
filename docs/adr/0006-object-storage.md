# 0006 — Object storage: S3 API, SeaweedFS as local default (deviation from MinIO)

- Status: accepted
- Date: 2026-11-28

## Context

The brief suggests MinIO locally. Since late 2025 MinIO no longer publishes community binaries or
container images (source only), and the server is AGPLv3. Images stuck on old versions accumulate
CVEs, which conflicts with the supply-chain requirements.

## Considered options

1. MinIO (old pinned image or self-built from source).
2. **SeaweedFS** (Apache-2.0), S3 gateway, active releases.
3. Garage (AGPLv3), RustFS (Apache-2.0, young), Ceph RGW (heavy).

## Decision outcome

SeaweedFS 4.55, pinned by digest. The application only speaks the S3 API through boto3 (path-style,
SigV4), so any S3-compatible service works in production (AWS S3, Ceph, MinIO if the operator wants).

- Credentials are generated into `.env` by `make setup`; the container writes its identity file at
  start-up (nothing secret in the repository).
- Presigned URLs are signed with a client configured for the *public* endpoint (the browser's
  host), expiring after 300 s by default.
- Buckets are private; objects are only reachable through presigned URLs issued after an
  authorisation check.

### Consequences

- Revisit if SeaweedFS S3 compatibility gaps appear (multipart upload is used from M2; covered by
  integration tests then).
