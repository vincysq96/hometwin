# Operating HomeTwin (v0.1)

This guide is for whoever runs a HomeTwin instance: installation, TLS, configuration, backups,
upgrades, privacy settings and security checks. The repository's `compose.yaml` +
`compose.prod.yaml` define the production-like stack used by the end-to-end tests; a real
deployment uses the same images with its own hostnames, TLS and secrets.

## 1. Components

| Service | Image | State |
|---|---|---|
| `web` | Caddy serving the built app, reverse proxy for `/api` | none |
| `api` | FastAPI (BFF: OIDC login, sessions, REST API) | none |
| `worker` | Celery: photo reconstruction, furniture detection, retention sweep (embedded beat) | none (models baked in, read-only) |
| `migrate` | Alembic migrations, runs once before the API | none |
| `postgres` | PostgreSQL 17: homes, variants, photos metadata, jobs, Keycloak DB | **volume `postgres-data`** |
| `seaweedfs` | S3-compatible object storage: photos | **volume `seaweedfs-data`** |
| `valkey` | Sessions and job queue | in memory (sessions are lost on restart: users sign in again) |
| `keycloak` | OIDC identity provider (production mode in `compose.prod.yaml`) | in `postgres` |

Only two volumes hold data: back them up (section 5).

## 2. Install

```sh
git clone <repo> hometwin && cd hometwin
node scripts/init-env.mjs        # .env with random secrets (mode 600); never commit it
make catalog                     # CC0 furniture, materials and styles (SHA-256 verified)
make up-prod                     # hardened stack on http://localhost:8088
```

For a public host, edit the hostnames before the first start (all must match the public URLs):

| Setting | Where | Example |
|---|---|---|
| `HOMETWIN_PUBLIC_WEB_ORIGIN` | api environment | `https://home.example.org` |
| `HOMETWIN_OIDC_ISSUER` | api environment | `https://id.example.org/realms/hometwin` |
| `KC_HOSTNAME` | keycloak environment | `https://id.example.org` |
| `S3_PUBLIC_ORIGIN` | web environment (CSP) | `https://files.example.org` |
| Client redirect URIs | Keycloak realm, client `hometwin-web` | `https://home.example.org/api/auth/callback` |

## 3. TLS and HTTP security

- Terminate TLS in front of `web`, Keycloak and the object storage (a load balancer or a second
  Caddy). Internal traffic stays on the private compose network.
- Enable HSTS: uncomment `Strict-Transport-Security` in `infra/docker/Caddyfile` once every origin
  is HTTPS. The session cookie is `__Host-`, `Secure`, `HttpOnly`, `SameSite=Lax`; browsers only
  send it over HTTPS (localhost is the exception browsers allow for development).
- The Caddyfile already sets a nonce-based CSP, COOP/COEP (credentialless)/CORP, `nosniff`,
  `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY` and a Permissions-Policy, and returns 404
  for hidden files and missing assets. Check after deploying: `make zap ZAP_TARGET=https://…`.
- Keycloak: production mode (`start`) with `KC_PROXY_HEADERS=xforwarded`; expose its admin console
  only on an internal network or VPN.

## 4. Configuration reference (environment)

| Variable | Default | Meaning |
|---|---|---|
| `PHOTO_RETENTION_DAYS` | `0` (keep) | Delete uploaded photos this many days after upload. Rooms and furniture already in a plan are unaffected. **Decide this with your privacy notice** |
| `HOMETWIN_SESSION_TTL_SECONDS` / `_IDLE_SECONDS` | 28800 / 3600 | Absolute and idle session lifetime |
| `HOMETWIN_RATE_LIMIT_PER_MINUTE` / `_AUTH_PER_MINUTE` | 300 / 20 | Per-client limits |
| `HOMETWIN_CLAMAV_HOST` | unset | Enable antivirus scanning of uploads (clamd INSTREAM, fails closed) |
| `HOMETWIN_ORT_THREADS` | CPU count | ONNX Runtime threads in the worker |
| `HOMETWIN_PLAN_MODEL` | `off` | `anthropic` lets users also send a floor-plan drawing to Anthropic's vision model (they are warned and must agree each time). The classic reading always runs on your server. **Decide this with your privacy notice** |
| `HOMETWIN_PLAN_MODEL_ID` | `claude-opus-5-5` | Model used when `HOMETWIN_PLAN_MODEL=anthropic` |
| `ANTHROPIC_API_KEY` | unset | Key for the vision model (worker only); without it the reading carries on without the model |
| `HOMETWIN_ENVIRONMENT` | `production` | `production` disables API docs and the OpenAPI document (the dev compose file sets `development`) |

Secrets (database, Keycloak admin, OIDC client secret, S3 keys) come from `.env` or your secret
manager; rotate them by updating the value and restarting the affected services (rotate the OIDC
client secret in Keycloak and `.env` together).

## 5. Backups and restore

Back up both volumes together (photos rows and objects must match). Stop writes or accept that
photos uploaded during the backup may be missing their object.

```sh
# Database (homes, variants, photos metadata, jobs, Keycloak users)
docker compose exec -T postgres pg_dumpall -U hometwin | gzip > backup-$(date +%F).sql.gz
# Object storage (photos)
docker run --rm -v hometwin_seaweedfs-data:/data -v "$PWD":/backup alpine \
  tar czf /backup/seaweedfs-$(date +%F).tgz -C /data .
```

Restore into a fresh stack: start `postgres` alone, `gunzip -c backup.sql.gz | docker compose exec
-T postgres psql -U hometwin postgres`, restore the SeaweedFS volume with `tar xzf` into the empty volume,
then start the rest. Test a restore at least once before relying on it.

## 6. Upgrades

1. Read the CHANGELOG (release notes list breaking changes and migrations).
2. Back up (section 5).
3. Pull the new images (signed: `cosign verify ghcr.io/<owner>/hometwin/api:<tag>
   --certificate-identity-regexp '.*' --certificate-oidc-issuer
   https://token.actions.githubusercontent.com`) or rebuild from the tag.
4. `docker compose -f compose.yaml -f compose.prod.yaml up -d`: `migrate` runs Alembic before the
   API starts. Scene documents carry `schemaVersion`; the scene-schema migration framework upgrades older documents on read and the API stores them upgraded on the next save (v1 → v2 since M6, ADR 0017). Older web clients cannot read v2 documents: upgrade the web and API images together.

## 7. Privacy operations (GDPR)

- Users export everything (ZIP: JSON + photos) and delete their account themselves from the home
  page ("Your data"). Deletion removes homes, variants, photos (also from object storage),
  reconstruction jobs and sessions, immediately.
- The identity at Keycloak (username, e-mail) is separate: delete it in the Keycloak admin console,
  or enable Keycloak's "Delete Account" required action so users can do it themselves.
- Photos are re-encoded at upload: no EXIF/GPS is stored. Set `PHOTO_RETENTION_DAYS` if photos
  should not be kept indefinitely.
- Logs contain user ids and request ids, never tokens or request bodies. Keycloak keeps login and
  admin events for 90 days.

## 8. Scaling

- `api` is stateless: run several replicas behind the proxy.
- `worker`: each replica runs `--beat` by default. With more than one worker, keep `--beat` on one
  replica only (override the command on the others) so the retention sweep is not duplicated
  (it is idempotent, so a duplicate run wastes work but deletes nothing extra).
- Reconstruction is CPU-bound: about 1.2 s per photo for room size, +6–9 s per photo for furniture
  on a 4-core laptop CPU.

## 9. Security checks you can run

| Command | What |
|---|---|
| `make audit` | Known vulnerabilities in npm and Python dependencies |
| `make zap` | OWASP ZAP baseline + API scan of the running production-like stack |
| `make sbom` | CycloneDX SBOMs (source tree and the three images) and the npm licence report |
| CI `security.yml` | gitleaks, CodeQL, Trivy (images and IaC), dependency audit, weekly |

The ASVS L2 self-assessment (`docs/security/asvs-l2.md`) lists what is the operator's
responsibility (TLS, encrypted volumes, central logs).
