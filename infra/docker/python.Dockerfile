# syntax=docker/dockerfile:1.7
# Multi-stage image for the Python services (api, worker). Base images pinned by digest
# (Renovate keeps them up to date). Final images run as a non-root user with no build tools.

ARG PYTHON_IMAGE=python:3.12-slim-trixie@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016
ARG UV_IMAGE=ghcr.io/astral-sh/uv:0.13.10@sha256:a3ea1357342c1a4bf9a0c53a3deb1b55379aefa037338d8113d5771efa01774f

FROM ${UV_IMAGE} AS uv

FROM ${PYTHON_IMAGE} AS base
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    UV_PROJECT_ENVIRONMENT=/app/.venv \
    PATH=/app/.venv/bin:$PATH
# Pull Debian security fixes newer than the base image digest (e.g. libzstd CVE-2026-124851).
RUN apt-get update && apt-get -y upgrade && rm -rf /var/lib/apt/lists/*
RUN groupadd --system --gid 10001 app && useradd --system --uid 10001 --gid app --no-create-home app
WORKDIR /app

# ---- dependency + source layer (shared) -------------------------------------------------
FROM base AS source
COPY --from=uv /uv /usr/local/bin/uv
COPY pyproject.toml uv.lock ./
COPY packages/scene-schema/python/pyproject.toml packages/scene-schema/python/pyproject.toml
COPY apps/api/pyproject.toml apps/api/pyproject.toml
COPY apps/worker/pyproject.toml apps/worker/pyproject.toml
COPY packages/scene-schema/python packages/scene-schema/python
COPY apps/api apps/api
COPY apps/worker apps/worker

# ---- development images (editable install, used with bind mounts by compose) -------------
FROM source AS api-dev
RUN uv sync --frozen --package hometwin-api && chown -R app:app /app
USER app
CMD ["uvicorn", "hometwin_api.main:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000", "--reload", "--reload-dir", "/app/apps/api/src"]

# ---- ML models: downloaded at build time from models.lock.json, SHA-256 verified (ADR 0013) --
FROM source AS models
RUN uv sync --frozen --no-dev --package hometwin-worker  && HOMETWIN_MODELS_DIR=/models python -m hometwin_worker.reconstruction.depth

FROM source AS worker-dev
RUN uv sync --frozen --package hometwin-worker && chown -R app:app /app
COPY --from=models --chown=root:root /models /opt/hometwin/models
ENV HOMETWIN_MODELS_DIR=/opt/hometwin/models
USER app
CMD ["celery", "-A", "hometwin_worker.app:celery_app", "worker", "--loglevel=INFO", "--concurrency=2", "--beat", "--schedule=/tmp/celerybeat-schedule"]

# ---- production builds (non-editable, no dev dependencies) -------------------------------
FROM source AS api-build
RUN uv sync --frozen --no-dev --no-editable --package hometwin-api

FROM source AS worker-build
RUN uv sync --frozen --no-dev --no-editable --package hometwin-worker

FROM base AS api
COPY --from=api-build /app/.venv /app/.venv
COPY --chown=root:root apps/api/alembic.ini /app/alembic.ini
COPY --chown=root:root apps/api/migrations /app/migrations
USER app
EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=3s --retries=5 \
  CMD ["python", "-c", "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/api/healthz', timeout=2).status == 200 else 1)"]
CMD ["uvicorn", "hometwin_api.main:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--no-server-header"]

FROM base AS worker
COPY --from=worker-build /app/.venv /app/.venv
# Read-only, root-owned model files: the worker never downloads anything at runtime.
COPY --from=models --chown=root:root /models /opt/hometwin/models
ENV HOMETWIN_MODELS_DIR=/opt/hometwin/models
USER app
CMD ["celery", "-A", "hometwin_worker.app:celery_app", "worker", "--loglevel=INFO", "--concurrency=2", "--beat", "--schedule=/tmp/celerybeat-schedule"]
