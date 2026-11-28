"""Liveness and readiness probes."""

from __future__ import annotations

import asyncio

from fastapi import APIRouter
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy import text

from ..deps import ContainerDep

router = APIRouter(prefix="/api", tags=["health"])
_CHECK_TIMEOUT = 3.0


class Health(BaseModel):
    status: str


class Readiness(BaseModel):
    status: str
    checks: dict[str, bool]


@router.get("/healthz", response_model=Health)
async def healthz() -> Health:
    """Process is up (no dependency checks)."""
    return Health(status="ok")


@router.get("/readyz", response_model=Readiness, responses={503: {"model": Readiness}})
async def readyz(container: ContainerDep) -> JSONResponse:
    """All dependencies reachable: PostgreSQL, Redis, object storage."""

    async def db() -> bool:
        async with container.engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
        return True

    async def redis() -> bool:
        return bool(await container.redis.ping())

    async def guarded(name: str, check: object) -> tuple[str, bool]:
        try:
            ok = await asyncio.wait_for(check(), _CHECK_TIMEOUT)  # type: ignore[operator]
        except Exception:  # noqa: BLE001 - a failing probe must never raise
            ok = False
        return name, bool(ok)

    results = dict(
        await asyncio.gather(
            guarded("database", db),
            guarded("redis", redis),
            guarded("storage", container.storage.ping),
        )
    )
    ready = all(results.values())
    body = Readiness(status="ok" if ready else "unavailable", checks=results)
    return JSONResponse(body.model_dump(), status_code=200 if ready else 503)
