"""Composition root: wires infrastructure adapters once per process."""

from __future__ import annotations

from dataclasses import dataclass

import httpx
from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from hometwin_api.application.photos import ImageProcessor, Scanner
from hometwin_api.application.ports import Clock, JobQueue
from hometwin_api.infrastructure.db import SystemClock, make_engine, make_session_factory
from hometwin_api.infrastructure.images import PillowImageProcessor
from hometwin_api.infrastructure.oidc import OidcClient
from hometwin_api.infrastructure.queue import CeleryJobQueue
from hometwin_api.infrastructure.ratelimit import RateLimiter
from hometwin_api.infrastructure.scanner import ClamdScanner, NoopScanner
from hometwin_api.infrastructure.sessions import SessionStore
from hometwin_api.infrastructure.storage import ObjectStorage
from hometwin_api.settings import Settings


@dataclass(slots=True)
class Container:
    settings: Settings
    engine: AsyncEngine
    session_factory: async_sessionmaker[AsyncSession]
    redis: Redis
    sessions: SessionStore
    rate_limiter: RateLimiter
    oidc: OidcClient
    storage: ObjectStorage
    http: httpx.AsyncClient
    clock: Clock
    image_processor: ImageProcessor
    scanner: Scanner
    queue: JobQueue

    async def aclose(self) -> None:
        await self.http.aclose()
        await self.redis.aclose()
        await self.engine.dispose()


def build_container(settings: Settings, *, http: httpx.AsyncClient | None = None) -> Container:
    engine = make_engine(settings.database_url.get_secret_value())
    redis = Redis.from_url(settings.redis_url.get_secret_value(), decode_responses=False)
    client = http or httpx.AsyncClient(timeout=httpx.Timeout(10.0), follow_redirects=False)
    return Container(
        settings=settings,
        engine=engine,
        session_factory=make_session_factory(engine),
        redis=redis,
        sessions=SessionStore(
            redis,
            ttl_seconds=settings.session_ttl_seconds,
            idle_seconds=settings.session_idle_seconds,
        ),
        rate_limiter=RateLimiter(redis),
        oidc=OidcClient(
            issuer=settings.oidc_issuer,
            discovery_url=settings.oidc_discovery_url,
            client_id=settings.oidc_client_id,
            client_secret=settings.oidc_client_secret.get_secret_value(),
            scopes=settings.oidc_scopes,
            http=client,
        ),
        storage=ObjectStorage(
            endpoint_url=settings.s3_endpoint_url,
            public_endpoint_url=settings.s3_public_endpoint_url,
            region=settings.s3_region,
            access_key_id=settings.s3_access_key_id.get_secret_value(),
            secret_access_key=settings.s3_secret_access_key.get_secret_value(),
            bucket=settings.s3_bucket,
            presign_ttl_seconds=settings.s3_presign_ttl_seconds,
        ),
        http=client,
        clock=SystemClock(),
        image_processor=PillowImageProcessor(),
        queue=CeleryJobQueue(settings.redis_url.get_secret_value()),
        scanner=ClamdScanner(settings.clamav_host, settings.clamav_port)
        if settings.clamav_host
        else NoopScanner(),
    )
