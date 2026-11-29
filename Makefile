# HomeTwin developer commands. Thin wrappers: every target maps to pnpm/uv/docker commands that
# CI runs too. Requires: Docker (with Compose v2), Node 24 (corepack), Python 3.12, uv.
# Windows: use the devcontainer or WSL (GNU make is not shipped with Windows).

SHELL := /bin/sh
PNPM ?= corepack pnpm
UV ?= uv
COMPOSE ?= docker compose
COMPOSE_PROD = $(COMPOSE) -f compose.yaml -f compose.prod.yaml

.DEFAULT_GOAL := help
.PHONY: help setup dev dev-detached down logs seed test test-py test-js test-integration lint \
        format typecheck codegen codegen-check build size e2e e2e-prod up-prod down-prod audit clean

help: ## Show available targets
	@grep -E '^[a-zA-Z_-]+:.*## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*## "}; {printf "  %-18s %s\n", $$1, $$2}'

setup: ## Install toolchains' dependencies, create .env with random secrets, build images
	$(PNPM) install --frozen-lockfile
	$(UV) sync --frozen --all-packages --all-groups
	node scripts/init-env.mjs
	$(MAKE) catalog
	-$(UV) run pre-commit install --install-hooks
	$(COMPOSE) build

catalog: ## Download (SHA-256 pinned), optimise, measure and validate the CC0 furniture catalogue
	$(PNPM) --filter @hometwin/catalog run build

catalog-thumbnails: ## Render catalogue thumbnails with the web renderer (needs make dev-detached)
	$(PNPM) --filter @hometwin/catalog run thumbnails

check-compose: ## Every workspace package must have a node_modules volume in compose.yaml
	node scripts/check-compose-volumes.mjs

dev: ## Run the whole stack in the foreground (web on http://localhost:5173)
	$(COMPOSE) up --build

dev-detached: ## Run the stack in the background and wait until the web app answers
	$(COMPOSE) up --build -d
	node scripts/wait-for.mjs http://localhost:5173/api/readyz 300

down: ## Stop the stack (keeps volumes)
	$(COMPOSE) down

logs: ## Follow logs
	$(COMPOSE) logs -f --tail=100

seed: ## Give the Keycloak demo user a sample home (dev only)
	$(COMPOSE) exec api python -m hometwin_api.seed

test: test-py test-js ## Unit + integration tests with coverage

test-py: ## Python tests (integration tests start Postgres/Valkey via Testcontainers)
	$(UV) run pytest packages/scene-schema/python --cov=hometwin_scene_schema --cov-fail-under=80
	$(UV) run pytest apps/api --cov=hometwin_api --cov-report=term-missing --cov-fail-under=80
	$(UV) run pytest apps/worker --cov=hometwin_worker --cov-fail-under=80

test-js: ## TypeScript tests (Vitest)
	$(PNPM) -r run test

lint: check-compose ## All linters and format checks
	$(PNPM) -r run lint
	$(PNPM) exec prettier --check .
	$(UV) run ruff check .
	$(UV) run ruff format --check .

format: ## Apply formatters
	$(PNPM) exec prettier --write .
	$(UV) run ruff format .
	$(UV) run ruff check --fix .

typecheck: ## tsc strict + mypy strict
	$(PNPM) -r run typecheck
	$(UV) run mypy apps/api/src apps/worker/src packages/scene-schema/python/src

codegen: ## Regenerate schema types/validators/models and the OpenAPI client
	node packages/scene-schema/fixtures/build-fixtures.mjs
	$(PNPM) --filter @hometwin/scene-schema run codegen
	$(UV) run python packages/scene-schema/python/codegen.py
	$(UV) run python apps/api/scripts/export_openapi.py
	$(PNPM) --filter @hometwin/api-client run codegen

codegen-check: codegen ## Fail if generated files are out of date (used in CI)
	git diff --exit-code -- packages/scene-schema packages/api-client

build: ## Production build of the web app
	$(PNPM) --filter @hometwin/web run build

size: build ## Bundle-size budget
	$(PNPM) --filter @hometwin/web run size

e2e: ## Playwright against the dev stack (start it with make dev-detached)
	$(PNPM) --filter @hometwin/web run e2e

up-prod: ## Production-like stack (hardened images, Caddy + strict CSP) on http://localhost:8088
	$(COMPOSE_PROD) up --build -d
	node scripts/wait-for.mjs http://localhost:8088/api/readyz 300

e2e-prod: ## Playwright against the production-like stack
	E2E_BASE_URL=http://localhost:8088 $(PNPM) --filter @hometwin/web run e2e

down-prod: ## Stop the production-like stack
	$(COMPOSE_PROD) down

audit: ## Dependency vulnerability audit
	$(PNPM) audit --prod
	$(UV) run pip-audit --strict --progress-spinner off

clean: ## Remove containers, volumes and build outputs
	$(COMPOSE) down -v
	rm -rf apps/web/dist coverage .coverage
