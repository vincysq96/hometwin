# 0001 — Monorepo layout and tooling

- Status: accepted
- Date: 2026-11-28

## Context and problem statement

HomeTwin has a TypeScript web app, a Python API, a Python ML worker and contracts shared between
them (scene schema, API client). Changes to a contract must land atomically with their consumers.

## Decision drivers

- Atomic cross-language changes; one CI pipeline.
- Reproducible installs (lockfiles) and fast local setup.
- Supply-chain hygiene (no install scripts by default, pinned versions).

## Considered options

1. One monorepo: pnpm workspaces (JS) + uv workspace (Python).
2. Polyrepo (web, api, worker, schema) with published packages.
3. Monorepo with Nx/Turborepo/Bazel.

## Decision outcome

Option 1. Structure: `apps/{web,api,worker}`, `packages/{scene-schema,api-client,catalog,eslint-config}`,
`infra/`, `docs/`. pnpm 10 (blocks dependency lifecycle scripts by default) and uv (fast, lockfile
`uv.lock`, workspaces). A Makefile exposes the standard commands (`setup dev test lint typecheck
e2e seed codegen`) used identically by humans and CI. Orchestrators like Nx are unnecessary at this
size; revisit if CI time exceeds ~15 minutes.

### Consequences

- Good: one PR changes schema + API + web; generated code is checked for drift in CI.
- Bad: GNU make is not native on Windows → documented devcontainer/WSL path.
- Versions pinned: Node 24 (`.nvmrc`), Python 3.12 (`.python-version`), pnpm via `packageManager`.
