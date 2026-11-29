"""Worker adapters against real PostgreSQL (migrated with the API's migrations) and real S3.

This is the contract test between the API schema and the worker's table declarations.
"""

from __future__ import annotations

import io
import json
import os
import time
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path

import boto3
import pytest
from alembic import command
from alembic.config import Config
from botocore.config import Config as BotoConfig
from PIL import Image
from sqlalchemy import create_engine, text
from testcontainers.community.postgres import PostgresContainer
from testcontainers.core.container import DockerContainer

from hometwin_worker.reconstruction import geometry
from hometwin_worker.reconstruction.adapters import S3PhotoSource, SqlJobStore, sync_url
from hometwin_worker.reconstruction.job import run_job

API = Path(__file__).resolve().parents[2] / "api"
BUCKET = "hometwin-worker-test"


@pytest.fixture(scope="module")
def db_url() -> Iterator[str]:
    with PostgresContainer("postgres:17.6-alpine", driver="asyncpg") as pg:
        url = pg.get_connection_url()
        cfg = Config(str(API / "alembic.ini"))
        cfg.set_main_option("script_location", str(API / "migrations"))
        os.environ["HOMETWIN_DATABASE_URL"] = url
        command.upgrade(cfg, "head")
        yield url


@pytest.fixture(scope="module")
def s3_url() -> Iterator[str]:
    container = (
        DockerContainer("chrislusf/seaweedfs:4.55")
        .with_command("server -s3 -dir=/data -ip.bind=0.0.0.0 -master.volumeSizeLimitMB=64")
        .with_exposed_ports(8333)
    )
    with container as weed:
        url = f"http://{weed.get_container_host_ip()}:{weed.get_exposed_port(8333)}"
        client = boto3.client(
            "s3",
            endpoint_url=url,
            region_name="us-east-1",
            aws_access_key_id="t",
            aws_secret_access_key="t",
            config=BotoConfig(s3={"addressing_style": "path"}),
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


class Estimator:
    def analyse(self, img: Image.Image, focal_35mm: float) -> geometry.PhotoGeometry:
        assert img.size == (64, 48)
        return geometry.PhotoGeometry(1.5, 1.0, 1.2, 1.8, 0.0, 0.0, 0.9, 40, 0.9)


def test_job_round_trip_on_real_infrastructure(db_url: str, s3_url: str) -> None:
    now = datetime.now(UTC)
    user, home, photo, job = (str(uuid.uuid4()) for _ in range(4))
    engine = create_engine(sync_url(db_url))
    buf = io.BytesIO()
    Image.new("RGB", (64, 48), (120, 110, 100)).save(buf, "JPEG")
    source = S3PhotoSource(s3_url, BUCKET, "t", "t")
    source._client.put_object(Bucket=BUCKET, Key=f"photos/{home}/x.jpg", Body=buf.getvalue())
    request = {
        "version": 1,
        "rooms": [{"ref": "r", "name": "Room", "width": 3.0, "photoIds": [photo] * 4}],
    }
    with engine.begin() as c:
        c.execute(
            text("INSERT INTO users VALUES (:id, 'iss', 'sub', :now)"), {"id": user, "now": now}
        )
        c.execute(
            text(
                "INSERT INTO homes (id, owner_id, name, version, created_at, updated_at, geometry) VALUES (:id, :u, 'H', 1, :now, :now, '{}')"
            ),
            {"id": home, "u": user, "now": now},
        )
        c.execute(
            text("INSERT INTO photos VALUES (:id, :h, :k, 64, 48, 100, 13.0, '{}', 'r', :now)"),
            {"id": photo, "h": home, "k": f"photos/{home}/x.jpg", "now": now},
        )
        c.execute(
            text(
                "INSERT INTO reconstruction_jobs VALUES (:id, :h, 'queued', 'queued', 0, CAST(:req AS jsonb), NULL, NULL, 0, :now, :now)"
            ),
            {"id": job, "h": home, "req": json.dumps(request), "now": now},
        )
    store = SqlJobStore(engine)
    assert run_job(job, store, source, Estimator()) == "succeeded"
    with engine.connect() as c:
        row = c.execute(
            text(
                "SELECT status, progress, attempts, result FROM reconstruction_jobs WHERE id = :id"
            ),
            {"id": job},
        ).one()
    assert (row.status, row.progress, row.attempts) == ("succeeded", 100, 1)
    proposal = row.result["rooms"][0]
    assert proposal["width"]["source"] == "text"
    assert proposal["depth"]["source"] == "photos+text-scale"
    # Each dimension = median of [front pair 1.5+1.5, side walls 1.0+1.2 of the two other photos]
    # = 2.2 h; width 3.0 m fixes h = 3.0 / 2.2, so depth = 2.2 h = 3.0 m.
    assert proposal["depth"]["value"] == pytest.approx(3.0, rel=0.01)
    assert run_job(job, store, source, Estimator()) == "succeeded"  # idempotent
    assert store.load(str(uuid.uuid4())) is None


def test_retention_sweep_on_real_infrastructure(db_url: str, s3_url: str) -> None:
    from datetime import timedelta

    from hometwin_worker.reconstruction.adapters import SqlPhotoIndex
    from hometwin_worker.retention import purge_expired_photos

    now = datetime.now(UTC)
    user, home = str(uuid.uuid4()), str(uuid.uuid4())
    old, fresh = str(uuid.uuid4()), str(uuid.uuid4())
    engine = create_engine(sync_url(db_url))
    source = S3PhotoSource(s3_url, BUCKET, "t", "t")
    for pid in (old, fresh):
        source._client.put_object(Bucket=BUCKET, Key=f"photos/{home}/{pid}.jpg", Body=b"x")
    with engine.begin() as c:
        c.execute(
            text("INSERT INTO users VALUES (:id, 'iss', :sub, :now)"),
            {"id": user, "sub": user, "now": now},
        )
        c.execute(
            text(
                "INSERT INTO homes (id, owner_id, name, version, created_at, updated_at, geometry) VALUES (:id, :u, 'H', 1, :now, :now, '{}')"
            ),
            {"id": home, "u": user, "now": now},
        )
        for pid, at in ((old, now - timedelta(days=40)), (fresh, now - timedelta(days=5))):
            c.execute(
                text("INSERT INTO photos VALUES (:id, :h, :k, 4, 3, 1, NULL, '{}', NULL, :at)"),
                {"id": pid, "h": home, "k": f"photos/{home}/{pid}.jpg", "at": at},
            )
    index = SqlPhotoIndex(engine)
    assert purge_expired_photos(index, source, now, days=0) == 0  # retention off
    assert purge_expired_photos(index, source, now, days=30, batch=1) == 1
    with engine.connect() as c:
        left = [
            str(r[0])
            for r in c.execute(text("SELECT id FROM photos WHERE home_id = :h"), {"h": home})
        ]
    assert left == [fresh]
    keys = [
        o["Key"]
        for o in source._client.list_objects_v2(Bucket=BUCKET, Prefix=f"photos/{home}/").get(
            "Contents", []
        )
    ]
    assert keys == [f"photos/{home}/{fresh}.jpg"]
    assert purge_expired_photos(index, source, now, days=30) == 0  # idempotent
