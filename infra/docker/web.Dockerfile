# syntax=docker/dockerfile:1.7
# Production web image: static build served by Caddy (Apache-2.0), which also reverse-proxies
# /api to the API so the browser sees a single origin (no CORS, first-party cookies).

ARG NODE_IMAGE=node:24-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530
ARG CADDY_IMAGE=caddy:2.11-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0

FROM ${NODE_IMAGE} AS build
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /src
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/web/package.json apps/web/package.json
COPY packages/api-client/package.json packages/api-client/package.json
COPY packages/scene-schema/package.json packages/scene-schema/package.json
COPY packages/eslint-config/package.json packages/eslint-config/package.json
COPY packages/editor-core/package.json packages/editor-core/package.json
COPY packages/catalog/package.json packages/catalog/package.json
RUN pnpm install --frozen-lockfile
COPY apps/web apps/web
COPY packages packages
# Catalogue: reuse a locally built one (with thumbnails) if present in the context, else build it
# from the SHA-256 pinned lockfile (network access needed once).
RUN test -f apps/web/public/catalog/catalog.json || pnpm --filter @hometwin/catalog run build
RUN pnpm --filter @hometwin/web run build

FROM ${CADDY_IMAGE} AS web
# Caddy ships with cap_net_bind_service as a file capability; we listen on :8080 and drop all
# capabilities at runtime, so remove it (otherwise exec fails under no-new-privileges). Base
# packages are upgraded first so fixed Alpine CVEs do not wait for a new Caddy image.
RUN apk upgrade --no-cache && apk add --no-cache libcap && setcap -r /usr/bin/caddy && apk del libcap
COPY --chown=root:root infra/docker/Caddyfile /etc/caddy/Caddyfile
COPY --from=build --chown=root:root /src/apps/web/dist /srv
USER 10001:10001
ENV XDG_DATA_HOME=/tmp/caddy-data XDG_CONFIG_HOME=/tmp/caddy-config
EXPOSE 8080
