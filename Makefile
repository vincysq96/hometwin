# HomeTwin developer commands. Thin wrappers: every target maps to pnpm/uv/docker commands that
# CI runs too. Requires: Docker (with Compose v2), Node 24 (corepack), Python 3.12, uv.
# Windows: use the devcontainer or WSL (GNU make is not shipped with Windows).

SHELL := /bin/sh
PNPM ?= corepack pnpm
UV ?= uv
COMPOSE ?= docker compose
COMPOSE_PROD = $(COMPOSE) -f compose.yaml -f compose.prod.yaml
SYFT_IMAGE ?= anchore/syft@sha256:e97e20b6e6d1699c60296b66ab337941724f9bd06ac279d893eda89601fc4b2a
ZAP_IMAGE ?= ghcr.io/zaproxy/zaproxy@sha256:d0fa70b1d435b883ed66ab97f8b50a5406dc75e9fbaeef80a8884293c8f9437c
# Linux: host networking reaches the stack on localhost. Docker Desktop: set
# ZAP_NET="--add-host=host.docker.internal:host-gateway" ZAP_TARGET=http://host.docker.internal:8088
ZAP_NET ?= --network host
ZAP_TARGET ?= http://localhost:8088

.DEFAULT_GOAL := help
.PHONY: help setup dev dev-detached down logs seed test test-py test-js test-integration lint \
        format typecheck codegen codegen-check build size e2e e2e-prod up-prod down-prod audit clean \
        models eval-synthetic eval-furniture zap sbom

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

models: ## Download the pinned ML models (SHA-256 verified) into apps/worker/.models
	uv run --package hometwin-worker python -m hometwin_worker.reconstruction.depth

eval-synthetic: models ## Render the synthetic dataset (needs make dev-detached) and report room-dimension errors
	uv run --package hometwin-worker python apps/worker/datasets/synthetic/generate.py --rooms 48
	node apps/worker/datasets/synthetic/render.mjs
	uv run --package hometwin-worker python apps/worker/datasets/synthetic/evaluate.py --split test

eval-furniture: models ## Render the synthetic furniture dataset (needs make dev-detached) and report detection/placement
	uv run --package hometwin-worker python apps/worker/datasets/synthetic/generate.py --profile furniture --rooms 48
	node apps/worker/datasets/synthetic/render.mjs --out apps/worker/datasets/synthetic/out-furniture
	uv run --package hometwin-worker python apps/worker/datasets/synthetic/evaluate_furniture.py --split test

eval-home: models ## Render the synthetic furnished-home dataset (needs make dev-detached) and report detection (M10)
	uv run --package hometwin-worker python apps/worker/datasets/synthetic/generate.py --profile home --rooms 64
	node apps/worker/datasets/synthetic/render.mjs --out apps/worker/datasets/synthetic/out-home
	uv run --package hometwin-worker python apps/worker/datasets/synthetic/evaluate_furniture.py --out apps/worker/datasets/synthetic/out-home --split test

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

zap: ## OWASP ZAP baseline + API scan of the production-like stack (run make up-prod first)
	cp packages/api-client/openapi.json .zap/openapi.json
	chmod a+w .zap # the ZAP image runs as an unprivileged user
	docker run --rm $(ZAP_NET) -v "$(CURDIR)/.zap:/zap/wrk:rw" $(ZAP_IMAGE) 		zap-baseline.py -t $(ZAP_TARGET) -c rules.tsv -r baseline.html -J baseline.json -m 2
	docker run --rm $(ZAP_NET) -v "$(CURDIR)/.zap:/zap/wrk:rw" $(ZAP_IMAGE) 		zap-api-scan.py -t /zap/wrk/openapi.json -f openapi -O $(ZAP_TARGET) -c rules.tsv 		-r api.html -J api.json

sbom: ## CycloneDX SBOMs of the source tree and the production images (run make up-prod first) into dist/sbom
	mkdir -p dist/sbom
	docker run --rm -v "$(CURDIR):/src:ro" -v "$(CURDIR)/dist/sbom:/out" $(SYFT_IMAGE) scan dir:/src 		--exclude './**/node_modules/**' --exclude './.venv/**' --exclude './apps/worker/.models/**' 		--exclude './apps/worker/datasets/**' -o cyclonedx-json=/out/hometwin-source.cdx.json -q
	for img in api worker web; do 		docker run --rm -v /var/run/docker.sock:/var/run/docker.sock -v "$(CURDIR)/dist/sbom:/out" 			$(SYFT_IMAGE) scan docker:hometwin-$$img:latest -o cyclonedx-json=/out/hometwin-$$img.cdx.json -q; 	done
	$(PNPM) licenses list --prod --json > dist/sbom/npm-licenses.json

down-prod: ## Stop the production-like stack
	$(COMPOSE_PROD) down

audit: ## Dependency vulnerability audit
	$(PNPM) audit --prod
	mkdir -p dist
	# Audit the locked third-party packages (workspace packages are not on PyPI).
	$(UV) export --frozen --all-packages --all-groups --no-emit-workspace -q -o dist/audit-requirements.txt
	$(UV) run pip-audit -r dist/audit-requirements.txt --require-hashes --disable-pip --strict --progress-spinner off

clean: ## Remove containers, volumes and build outputs
	$(COMPOSE) down -v
	rm -rf apps/web/dist coverage .coverage
