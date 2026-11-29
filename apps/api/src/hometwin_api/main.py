"""Application factory. `uvicorn hometwin_api.main:create_app --factory`."""

from __future__ import annotations

from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.routing import APIRoute

from hometwin_api.infrastructure.observability import configure_logging, configure_tracing
from hometwin_api.interfaces.http.container import Container, build_container
from hometwin_api.interfaces.http.deps import CSRF_HEADER
from hometwin_api.interfaces.http.middleware import BodySizeLimitMiddleware, install_middleware
from hometwin_api.interfaces.http.problems import install_problem_handlers
from hometwin_api.interfaces.http.routers import (
    account,
    auth,
    health,
    homes,
    photos,
    reconstructions,
    variants,
)
from hometwin_api.settings import Settings, get_settings

API_VERSION = "0.1.0"


def _operation_id(route: APIRoute) -> str:
    return route.name


def create_app(
    settings: Settings | None = None,
    container_factory: Callable[[Settings], Container] = build_container,
) -> FastAPI:
    settings = settings or get_settings()
    configure_logging(settings.log_level)
    docs = settings.environment != "production"

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        container = container_factory(settings)
        app.state.container = container
        try:
            yield
        finally:
            await container.aclose()

    app = FastAPI(
        title="HomeTwin API",
        version=API_VERSION,
        lifespan=lifespan,
        docs_url="/api/docs" if docs else None,
        redoc_url=None,
        openapi_url="/api/openapi.json" if docs else None,
        # Stable, readable operation ids for the generated TS client (listHomes, createHome, ...).
        generate_unique_id_function=_operation_id,
    )
    install_problem_handlers(app)
    app.add_middleware(
        BodySizeLimitMiddleware,
        max_bytes=settings.max_body_bytes,
        max_upload_bytes=settings.max_upload_bytes,
    )
    install_middleware(app, hsts=settings.hsts_enabled, docs_enabled=docs)
    if settings.cors_allowed_origins:
        # Same-origin deployments (web + API behind one proxy) need no CORS at all.
        app.add_middleware(
            CORSMiddleware,
            allow_origins=sorted(settings.allowed_origins),
            allow_credentials=True,
            allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE"],
            allow_headers=["Content-Type", "If-Match", CSRF_HEADER, "X-Request-ID"],
            expose_headers=["ETag", "Location", "X-Request-ID"],
            max_age=600,
        )
    app.include_router(health.router)
    app.include_router(auth.router)
    app.include_router(homes.router)
    app.include_router(variants.router)
    app.include_router(photos.router)
    app.include_router(reconstructions.router)
    app.include_router(account.router)

    if settings.otel_enabled:
        from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor

        configure_tracing("hometwin-api")
        FastAPIInstrumentor.instrument_app(app, excluded_urls="/api/healthz,/api/readyz")
    return app
