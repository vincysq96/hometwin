# Contributing to HomeTwin

Thanks for helping! By participating you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).

## Development setup

See the README quickstart (`make setup && make dev`). On Windows use the devcontainer
(`.devcontainer/`) or WSL 2.

## Workflow

1. Open an issue for anything non-trivial; architecture changes need an ADR
   (`docs/adr/NNNN-title.md`, MADR format).
2. Branch from `main`; keep PRs small and focused.
3. Commits follow [Conventional Commits](https://www.conventionalcommits.org/)
   (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`, `ci:`). The changelog and version are
   generated from them by release-please.
4. Before pushing: `make lint typecheck test` (and `make e2e` for UI/auth changes).
5. If you change `packages/scene-schema/schema/*.json` or API routes, run `make codegen` and commit
   the generated files. A schema change that alters stored documents needs a new schema version
   and a migration in **both** TS and Python, with fixtures.

## Quality bar

- TypeScript strict, ESLint (type-aware), Prettier; Python Ruff + mypy strict.
- ≥ 80 % coverage on domain logic (enforced in CI).
- No business logic in React components or HTTP handlers.
- Errors are explicit: RFC 9457 on the API, no swallowed exceptions.
- No disabled tests, no hidden TODOs: open an issue instead.

## Dependencies

Every new dependency needs a reason in the PR, a compatible licence (Apache-2.0 compatible:
MIT, BSD, Apache-2.0, ISC, MPL-2.0 as a library…), signs of maintenance, and an entry in
[THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md). ML weights and 3D assets need their licence
verified explicitly (many weights are non-commercial or region-restricted).

## Security

Never commit secrets (gitleaks runs in pre-commit and CI). Report vulnerabilities privately as
described in [SECURITY.md](SECURITY.md).
