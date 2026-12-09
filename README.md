# HomeTwin

Open-source, self-hosted web app to build a 3D twin of your home from photos and short
descriptions, rearrange the furniture and preview it in different interior styles.
**The AI proposes, you correct**: every reconstructed element is editable, and your 2D plan is the
source of truth.

> Status: **v0.1 + M10**. Cut-away "dollhouse" 3D views with real-time shadows and ambient
> occlusion; light and dark themes and a command palette. Rooms of any shape from text, drawing or photos; attics with sloped
> ceilings, exposed beams, skylights and roofs; several floors joined by stairs you can walk up;
> snapping when drawing; furniture from photos, and pieces resting on other furniture; a
> CC0 catalogue of 190 real-scale pieces (kitchens, appliances, bathrooms, bedrooms, living) and 15 materials; a French window; synchronised 2D/3D editing; variants;
> 7 declarative styles; side-by-side comparison; PNG/GLB export; self-service data export and
> account deletion. Security and accessibility reviewed (ASVS L2 self-assessment, OWASP ZAP, axe
> WCAG 2.2 AA). Reports: [M0](docs/plan/m0-report.md) · [M1](docs/plan/m1-report.md) ·
> [M2](docs/plan/m2-report.md) · [M3](docs/plan/m3-report.md) · [M4](docs/plan/m4-report.md) ·
> [M5](docs/plan/m5-report.md) · [M6](docs/plan/m6-report.md) · [M7](docs/plan/m7-report.md) · [M8](docs/plan/m8-report.md) ·
> [M9](docs/plan/m9-report.md) · [M10](docs/plan/m10-report.md).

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
| `make catalog` / `make catalog-thumbnails` | Build the catalogue (furniture, materials, styles) / render its thumbnails (needs the dev stack) |
| `make dev-detached && make e2e` | Playwright end-to-end tests against the dev stack |
| `make up-prod && make e2e-prod` | Hardened images + Caddy with strict CSP on http://localhost:8088 |
| `make models` | Download the pinned ML models (SHA-256 verified) for local worker runs |
| `make eval-synthetic` | Render the synthetic room dataset and print room-dimension errors (needs the dev stack) |
| `make eval-furniture` | Render the synthetic furniture dataset and print detection/placement metrics (needs the dev stack) |
| `make audit` | pnpm audit + pip-audit |
| `make zap` | OWASP ZAP baseline + API scan of the production-like stack |
| `make sbom` | CycloneDX SBOMs (source and images) and the npm licence report into `dist/sbom` |

## Repository layout

```
apps/web        React + Vite + React Three Fiber
apps/api        FastAPI (clean architecture), Alembic migrations
apps/worker     Celery worker: room and furniture from photos (depth + detection models, geometry)
packages/scene-schema   JSON Schema source of truth → TS + Pydantic, migrations, fixtures
packages/api-client     OpenAPI contract + generated TS client
packages/editor-core    Framework-free editor logic: commands, undo/redo, geometry, collisions, text parser
packages/catalog        CC0 furniture catalogue: sources, lockfile, asset pipeline
infra/          Dockerfiles, Caddy, Keycloak realm, storage init
docs/           architecture (C4), ADRs, threat model, plans and milestone reports
```

## Documentation

[User guide](docs/user-guide.md) · [Operations (install, TLS, backups, upgrades)](docs/operations.md) ·
[Architecture](docs/architecture.md) · [ADRs](docs/adr/) · [Threat model](docs/security/threat-model.md) ·
[ASVS L2 self-assessment](docs/security/asvs-l2.md) · [Accessibility](docs/accessibility.md) · [Contributing](CONTRIBUTING.md) ·
[Security policy](SECURITY.md) · [Third-party licences](THIRD_PARTY_LICENSES.md)

## Licence

[Apache-2.0](LICENSE).
