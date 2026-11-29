# HomeTwin

Open-source, self-hosted web app to build a 3D twin of your home from photos and short
descriptions, rearrange the furniture and preview it in different interior styles.
**The AI proposes, you correct**: every reconstructed element is editable, and your 2D plan is the
source of truth.

> Status: **M1 — manual modelling**. Describe rooms in text or draw walls, add doors and windows,
> furnish from a CC0 catalogue of 28 real-scale models, edit in synchronised 2D plan and 3D views
> with undo/redo, snapping and collision warnings, and keep several variants per home. Photo
> reconstruction arrives in M2. Reports: [M0](docs/plan/m0-report.md), [M1](docs/plan/m1-report.md).

## Quickstart

Requirements: Docker with Compose v2, Node 24, Python 3.12, [uv](https://docs.astral.sh/uv/),
GNU make (Linux/macOS; on Windows use the devcontainer or WSL).

```sh
git clone <this repo> hometwin && cd hometwin
make setup      # deps, .env with random secrets, CC0 furniture catalogue, images
make dev        # starts everything; open http://localhost:5173
```

Sign in with user `demo` and the `KEYCLOAK_DEMO_PASSWORD` from your generated `.env`
(or register a new account). `make seed` gives the demo user a sample home.

| URL | What |
|---|---|
| http://localhost:5173 | Web app (dev server) |
| http://localhost:5173/demo | Sample home in 3D (no login) |
| http://localhost:8000/api/docs | API docs (dev only) |
| http://localhost:8080 | Keycloak (admin user `admin`, password in `.env`) |

## Common commands

| Command | Does |
|---|---|
| `make test` | Python (incl. Testcontainers integration) and TypeScript tests with coverage gates |
| `make lint` / `make typecheck` | ESLint, Prettier, Ruff / tsc strict, mypy strict |
| `make codegen` | Regenerate schema types/validators/models and the API client |
| `make catalog` / `make catalog-thumbnails` | Build the furniture catalogue / render its thumbnails (needs the dev stack) |
| `make dev-detached && make e2e` | Playwright end-to-end tests against the dev stack |
| `make up-prod && make e2e-prod` | Hardened images + Caddy with strict CSP on http://localhost:8088 |
| `make audit` | pnpm audit + pip-audit |

## Repository layout

```
apps/web        React + Vite + React Three Fiber
apps/api        FastAPI (clean architecture), Alembic migrations
apps/worker     Celery worker (reconstruction pipeline from M2)
packages/scene-schema   JSON Schema source of truth → TS + Pydantic, migrations, fixtures
packages/api-client     OpenAPI contract + generated TS client
packages/editor-core    Framework-free editor logic: commands, undo/redo, geometry, collisions, text parser
packages/catalog        CC0 furniture catalogue: sources, lockfile, asset pipeline
infra/          Dockerfiles, Caddy, Keycloak realm, storage init
docs/           architecture (C4), ADRs, threat model, plans and milestone reports
```

## Documentation

[Architecture](docs/architecture.md) · [ADRs](docs/adr/) ·
[Threat model](docs/security/threat-model.md) · [Contributing](CONTRIBUTING.md) ·
[Security policy](SECURITY.md) · [Third-party licences](THIRD_PARTY_LICENSES.md)

## Licence

[Apache-2.0](LICENSE).
