"""Infrastructure adapters for the worker: PostgreSQL job store and S3 photo source.

The worker does not import the API package; it declares only the columns it touches. Their
compatibility with the API's migrations is covered by the worker integration test.
"""

from __future__ import annotations

import io
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError, EndpointConnectionError
from PIL import Image
from sqlalchemy import (
    Column,
    DateTime,
    Float,
    Integer,
    MetaData,
    String,
    Table,
    create_engine,
    delete,
    select,
    update,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.engine import Engine
from sqlalchemy.exc import OperationalError

from ..retention import ExpiredPhoto
from .job import JobRecord, PhotoInfo, TransientError

metadata = MetaData()
jobs = Table(
    "reconstruction_jobs",
    metadata,
    Column("id", UUID(as_uuid=False), primary_key=True),
    Column("status", String),
    Column("stage", String),
    Column("progress", Integer),
    Column("request", JSONB),
    Column("result", JSONB),
    Column("error", String),
    Column("attempts", Integer),
    Column("updated_at", DateTime(timezone=True)),
)
photos = Table(
    "photos",
    metadata,
    Column("id", UUID(as_uuid=False), primary_key=True),
    Column("storage_key", String),
    Column("focal_35mm", Float),
    Column("created_at", DateTime(timezone=True)),
)


def sync_url(url: str) -> str:
    """The API uses asyncpg; the worker uses psycopg (synchronous) on the same database."""
    return url.replace("postgresql+asyncpg://", "postgresql+psycopg://", 1)


class SqlJobStore:
    def __init__(self, engine: Engine) -> None:
        self._engine = engine

    @property
    def engine(self) -> Engine:
        return self._engine

    @classmethod
    def from_url(cls, url: str) -> SqlJobStore:
        return cls(create_engine(sync_url(url), pool_pre_ping=True))

    def load(self, job_id: str) -> JobRecord | None:
        try:
            with self._engine.connect() as c:
                row = c.execute(select(jobs).where(jobs.c.id == job_id)).mappings().first()
        except OperationalError as exc:
            raise TransientError("database unavailable") from exc
        if row is None:
            return None
        return JobRecord(
            id=str(row["id"]),
            status=row["status"],
            request=row["request"],
            attempts=row["attempts"],
        )

    def update(self, job_id: str, **fields: Any) -> None:
        try:
            with self._engine.begin() as c:
                c.execute(
                    update(jobs)
                    .where(jobs.c.id == job_id)
                    .values(**fields, updated_at=datetime.now(UTC))
                )
        except OperationalError as exc:
            raise TransientError("database unavailable") from exc

    def photo_info(self, photo_ids: list[str]) -> dict[str, PhotoInfo]:
        if not photo_ids:
            return {}
        try:
            with self._engine.connect() as c:
                rows = c.execute(select(photos).where(photos.c.id.in_(photo_ids))).mappings().all()
        except OperationalError as exc:
            raise TransientError("database unavailable") from exc
        return {
            str(r["id"]): PhotoInfo(storage_key=r["storage_key"], focal_35mm=r["focal_35mm"])
            for r in rows
        }


class S3PhotoSource:
    def __init__(
        self,
        endpoint_url: str,
        bucket: str,
        access_key: str,
        secret_key: str,
        region: str = "us-east-1",
    ) -> None:
        self._client = boto3.client(
            "s3",
            endpoint_url=endpoint_url,
            region_name=region,
            aws_access_key_id=access_key,
            aws_secret_access_key=secret_key,
            config=Config(s3={"addressing_style": "path"}, retries={"max_attempts": 3}),
        )
        self._bucket = bucket

    def open(self, storage_key: str) -> Image.Image:
        try:
            body = self._client.get_object(Bucket=self._bucket, Key=storage_key)["Body"].read()
        except (EndpointConnectionError, BotoCoreError) as exc:
            raise TransientError("object storage unavailable") from exc
        except ClientError as exc:
            raise TransientError(
                f"object storage error: {exc.response.get('Error', {}).get('Code')}"
            ) from exc
        # Stored photos were re-encoded by the API; still decode defensively.
        img = Image.open(io.BytesIO(body), formats=["JPEG"])
        img.load()
        return img

    def delete(self, keys: Sequence[str]) -> None:
        """Delete objects (S3 DeleteObjects, 1000 keys per call); missing keys are not errors."""
        try:
            for i in range(0, len(keys), 1000):
                chunk = keys[i : i + 1000]
                if chunk:
                    self._client.delete_objects(
                        Bucket=self._bucket,
                        Delete={"Objects": [{"Key": k} for k in chunk], "Quiet": True},
                    )
        except (EndpointConnectionError, BotoCoreError, ClientError) as exc:
            raise TransientError("object storage unavailable") from exc


class SqlPhotoIndex:
    """Photos past their retention date (worker side of the photos table)."""

    def __init__(self, engine: Engine) -> None:
        self._engine = engine

    def expired(self, before: datetime, limit: int) -> Sequence[ExpiredPhoto]:
        with self._engine.connect() as c:
            rows = c.execute(
                select(photos.c.id, photos.c.storage_key)
                .where(photos.c.created_at < before)
                .order_by(photos.c.created_at)
                .limit(limit)
            ).all()
        return [ExpiredPhoto(str(r.id), r.storage_key) for r in rows]

    def delete(self, photo_ids: Sequence[str]) -> None:
        with self._engine.begin() as c:
            c.execute(delete(photos).where(photos.c.id.in_(list(photo_ids))))
