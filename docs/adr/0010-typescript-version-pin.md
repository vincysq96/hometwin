# 0010 — TypeScript version pin

- Status: accepted
- Date: 2026-11-28

## Context

TypeScript 7 (native compiler) is the current release, but `typescript-eslint` 8.74 supports
`>=4.8.4 <6.1.0`. Type-aware lint rules are part of the quality gate.

## Decision

Pin `typescript ~6.0.3` across the workspace (Renovate rule `allowedVersions <6.1`). Re-evaluate
when typescript-eslint supports TS 7.

All packages use `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
`verbatimModuleSyntax`. Exception: `apps/web` disables `exactOptionalPropertyTypes` because the
generated API client (ADR 0008) is not written for it.
