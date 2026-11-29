"""Integration fixtures: real PostgreSQL and Valkey (Redis protocol) in containers, real migrations."""

from __future__ import annotations

import os
from collections.abc import AsyncIterator, Iterator
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import httpx
import pytest
from alembic import command
from alembic.config import Config
from asgi_lifespan import LifespanManager
from fastapi import FastAPI
from pydantic import SecretStr
from sqlalchemy import text
from testcontainers.community.postgres import PostgresContainer
from testcontainers.core.container import DockerContainer
from testcontainers.core.wait_strategies import LogMessageWaitStrategy

from hometwin_api.interfaces.http.container import Container, build_container
from hometwin_api.main import create_app
from hometwin_api.settings import Settings
from tests.fake_oidc import CLIENT_ID, CLIENT_SECRET, DISCOVERY, ISSUER, FakeOidcProvider

API_ROOT = Path(__file__).resolve().parents[2]
WEB = "https://web.test"
POSTGRES_IMAGE = os.environ.get("TEST_POSTGRES_IMAGE", "postgres:17.6-alpine")
VALKEY_IMAGE = os.environ.get("TEST_VALKEY_IMAGE", "valkey/valkey:8.1-alpine")


@pytest.fixture(scope="session")
def postgres_url() -> Iterator[str]:
    with PostgresContainer(POSTGRES_IMAGE, driver="asyncpg") as pg:
        yield pg.get_connection_url()


@pytest.fixture(scope="session")
def redis_url() -> Iterator[str]:
    container = (
        DockerContainer(VALKEY_IMAGE)
        .with_exposed_ports(6379)
        .waiting_for(LogMessageWaitStrategy("Ready to accept connections"))
    )
    with container as valkey:
        yield f"redis://{valkey.get_container_host_ip()}:{valkey.get_exposed_port(6379)}/0"


def alembic_config(url: str) -> Config:
    cfg = Config(str(API_ROOT / "alembic.ini"))
    cfg.set_main_option("script_location", str(API_ROOT / "migrations"))
    cfg.cmd_opts = None
    os.environ["HOMETWIN_DATABASE_URL"] = url
    return cfg


@pytest.fixture(scope="session")
def migrated(postgres_url: str) -> str:
    command.upgrade(alembic_config(postgres_url), "head")
    return postgres_url


def make_settings(db: str, redis: str, **overrides: object) -> Settings:
    values: dict[str, object] = {
        "environment": "test",
        "database_url": SecretStr(db),
        "redis_url": SecretStr(redis),
        "public_web_origin": WEB,
        "oidc_issuer": ISSUER,
        "oidc_discovery_url": DISCOVERY,
        "oidc_client_id": CLIENT_ID,
        "oidc_client_secret": SecretStr(CLIENT_SECRET),
        "s3_endpoint_url": "http://127.0.0.1:9",
        "s3_public_endpoint_url": "http://127.0.0.1:9",
    }
    values.update(overrides)
    return Settings.model_validate(values)


class FakeStorage:
    def __init__(self) -> None:
        self.up = True

    async def ping(self) -> bool:
        return self.up

    def presign_get(self, key: str) -> str:
        return f"https://storage.test/{key}?sig=x"


@dataclass
class Harness:
    app: FastAPI
    provider: FakeOidcProvider
    storage: FakeStorage
    container: Container

    def client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            transport=httpx.ASGITransport(app=self.app),
            base_url=WEB,
            headers={"Origin": WEB},
        )

    async def login(self, client: httpx.AsyncClient, sub: str) -> str:
        """Full browser-like login. Returns the CSRF token for the new session."""
        start = await client.get("/api/auth/login", params={"returnTo": "/homes"})
        assert start.status_code == 302
        query = parse_qs(urlparse(start.headers["location"]).query)
        code = self.provider.issue_code(sub=sub, nonce=query["nonce"][0])
        done = await client.get(
            "/api/auth/callback", params={"state": query["state"][0], "code": code}
        )
        assert done.status_code == 302, done.text
        assert done.headers["location"] == f"{WEB}/homes"
        session = await client.get("/api/auth/session")
        assert session.json()["authenticated"] is True
        token: str = session.json()["csrfToken"]
        client.headers["X-CSRF-Token"] = token
        return token


@pytest.fixture
def settings_overrides() -> dict[str, object]:
    return {}


@pytest.fixture
async def harness(
    migrated: str, redis_url: str, settings_overrides: dict[str, object]
) -> AsyncIterator[Harness]:
    provider, storage = FakeOidcProvider(), FakeStorage()
    holder: dict[str, Container] = {}

    def factory(settings: Settings) -> Container:
        container = build_container(settings, http=provider.http_client())
        container.storage = storage  # type: ignore[assignment]
        holder["c"] = container
        return container

    app = create_app(make_settings(migrated, redis_url, **settings_overrides), factory)
    async with LifespanManager(app):
        container = holder["c"]
        await container.redis.flushdb()
        async with container.engine.begin() as conn:
            await conn.execute(text("TRUNCATE variants, homes, users CASCADE"))
        yield Harness(app=app, provider=provider, storage=storage, container=container)
