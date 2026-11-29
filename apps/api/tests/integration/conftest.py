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
SEAWEEDFS_IMAGE = os.environ.get("TEST_SEAWEEDFS_IMAGE", "chrislusf/seaweedfs:4.55")
BUCKET = "hometwin-test"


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


@pytest.fixture(scope="session")
def s3_url() -> Iterator[str]:
    """A real S3 endpoint (SeaweedFS, no auth configured inside the test container)."""
    import time

    import boto3
    from botocore.config import Config as BotoConfig

    container = (
        DockerContainer(SEAWEEDFS_IMAGE)
        .with_command("server -s3 -dir=/data -ip.bind=0.0.0.0 -master.volumeSizeLimitMB=64")
        .with_exposed_ports(8333)
    )
    with container as weed:
        url = f"http://{weed.get_container_host_ip()}:{weed.get_exposed_port(8333)}"
        client = boto3.client(
            "s3",
            endpoint_url=url,
            region_name="us-east-1",
            aws_access_key_id="test",
            aws_secret_access_key="test",
            config=BotoConfig(s3={"addressing_style": "path"}, retries={"max_attempts": 1}),
        )
        deadline = time.monotonic() + 90
        while True:
            try:
                client.create_bucket(Bucket=BUCKET)
                break
            except Exception:
                if time.monotonic() > deadline:
                    raise
                time.sleep(1)
        yield url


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
        "s3_bucket": BUCKET,
        "s3_access_key_id": SecretStr("test"),
        "s3_secret_access_key": SecretStr("test"),
    }
    values.update(overrides)
    return Settings.model_validate(values)


class RecordingQueue:
    """Stands in for Celery: records enqueued job ids (the worker is tested separately)."""

    def __init__(self) -> None:
        self.jobs: list[str] = []

    def enqueue_reconstruction(self, job_id: object) -> None:
        self.jobs.append(str(job_id))


class StorageSwitch:
    """Lets a test simulate an object-storage outage for the readiness probe."""

    def __init__(self) -> None:
        self.up = True


@dataclass
class Harness:
    app: FastAPI
    provider: FakeOidcProvider
    storage: StorageSwitch
    container: Container
    queue: RecordingQueue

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
    migrated: str, redis_url: str, s3_url: str, settings_overrides: dict[str, object]
) -> AsyncIterator[Harness]:
    provider, storage, queue = FakeOidcProvider(), StorageSwitch(), RecordingQueue()
    holder: dict[str, Container] = {}

    def factory(settings: Settings) -> Container:
        container = build_container(settings, http=provider.http_client())
        real_ping = container.storage.ping

        async def ping() -> bool:
            return storage.up and await real_ping()

        container.storage.ping = ping  # type: ignore[method-assign]
        container.queue = queue
        holder["c"] = container
        return container

    overrides = {"s3_endpoint_url": s3_url, "s3_public_endpoint_url": s3_url, **settings_overrides}
    app = create_app(make_settings(migrated, redis_url, **overrides), factory)
    async with LifespanManager(app):
        container = holder["c"]
        await container.redis.flushdb()
        async with container.engine.begin() as conn:
            await conn.execute(
                text("TRUNCATE reconstruction_jobs, photos, variants, homes, users CASCADE")
            )
        yield Harness(app=app, provider=provider, storage=storage, container=container, queue=queue)
