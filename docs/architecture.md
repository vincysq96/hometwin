# HomeTwin architecture

Diagrams follow the [C4 model](https://c4model.com). Decisions are recorded in [ADRs](adr/).

## Level 1 — System context

```mermaid
C4Context
  title HomeTwin — system context
  Person(user, "Home owner", "Models their home, arranges furniture, compares styles")
  System(hometwin, "HomeTwin", "Self-hosted web app: 3D home twin, AI-assisted reconstruction")
  System_Ext(idp, "OIDC provider", "Keycloak (bundled) or any OIDC IdP")
  System_Ext(llm, "External VLM/LLM API", "Optional plugin, disabled by default")
  Rel(user, hometwin, "Uses", "HTTPS")
  Rel(user, idp, "Signs in", "HTTPS")
  Rel(hometwin, idp, "Code exchange, JWKS", "OIDC")
  Rel(hometwin, llm, "Optional prompts", "HTTPS")
```

## Level 2 — Containers

```mermaid
C4Container
  title HomeTwin — containers
  Person(user, "Home owner")
  System_Boundary(ht, "HomeTwin") {
    Container(proxy, "Web server", "Caddy", "Serves the SPA, strict CSP, proxies /api")
    Container(web, "Web app", "React, three.js (R3F)", "2D plan + 3D editor in the browser")
    Container(api, "API", "Python, FastAPI", "Auth (BFF), homes, scenes, jobs; RFC 9457 errors")
    Container(worker, "Worker", "Python, Celery", "Reconstruction pipeline stages (M2+)")
    ContainerDb(db, "Database", "PostgreSQL", "Users, homes, scene documents, job state")
    ContainerDb(kv, "Valkey", "Redis protocol", "Sessions, rate limits, job queue")
    ContainerDb(s3, "Object storage", "S3 (SeaweedFS)", "Photos, generated assets")
  }
  System_Ext(idp, "Keycloak")
  Rel(user, proxy, "HTTPS")
  Rel(proxy, web, "static files")
  Rel(proxy, api, "/api")
  Rel(api, db, "SQL")
  Rel(api, kv, "sessions, enqueue")
  Rel(api, s3, "presign")
  Rel(user, s3, "presigned GET/PUT")
  Rel(worker, kv, "consume")
  Rel(worker, db, "job state")
  Rel(worker, s3, "read/write")
  Rel(api, idp, "OIDC back-channel")
```

## Level 3 — API components

```mermaid
flowchart TB
  subgraph interfaces/http
    R[Routers: auth, homes, health] --> D[Dependencies: actor, CSRF, UoW]
    M[Middleware: correlation id, security headers, rate limit]
    P[Problem Details handlers]
  end
  subgraph application
    U[Use cases] --> PT[Ports: repositories, UoW, clock]
  end
  subgraph domain
    E[Entities: User, Home; rules; errors]
  end
  subgraph infrastructure
    SQL[SQLAlchemy repos/UoW] -.implements.-> PT
    OIDC[OIDC client]
    SES[Session store]
    RL[Rate limiter]
    S3[Object storage]
  end
  R --> U --> E
  D --> SES
  R --> OIDC
  M --> RL
```

## Shared contracts

- **Scene schema** (`packages/scene-schema`): JSON Schema → TS types + Ajv standalone validators,
  Pydantic models; mirrored integrity checks and migrations; shared fixtures. Units and axes:
  [ADR 0003](adr/0003-units-and-coordinate-system.md).
- **API** (`packages/api-client`): OpenAPI exported from FastAPI → generated TS SDK.

## Runtime topologies

| Mode | Command | Notes |
|---|---|---|
| Dev | `make dev` | Vite dev server :5173 proxies `/api`; hot reload for API (polling on Docker Desktop) |
| Production-like | `make up-prod` | Hardened images; Caddy :8088 with per-request CSP nonce |
| Tests | `make test` | Testcontainers start PostgreSQL + Valkey per session |

## Extension points

Future layers (e.g. smart devices) plug in through `HomeGeometry.layers`: a namespaced
(`devices.smart-home`), versioned, opaque payload the core never interprets. A plugin registry on
the web and API side arrives with the first real layer (planned ADR 0014).
