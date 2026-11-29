"""SQLAlchemy ORM mapping, repositories and unit of work (PostgreSQL)."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, datetime
from types import TracebackType
from typing import Any, Self
from uuid import UUID

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    UniqueConstraint,
    delete,
    func,
    select,
    update,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from hometwin_api.domain.model import Home, Photo, ReconstructionJob, User, Variant


class Base(DeclarativeBase):
    pass


class UserRow(Base):
    __tablename__ = "users"
    __table_args__ = (UniqueConstraint("issuer", "subject", name="uq_users_identity"),)

    id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True)
    issuer: Mapped[str] = mapped_column(String(512))
    subject: Mapped[str] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class HomeRow(Base):
    __tablename__ = "homes"
    __table_args__ = (CheckConstraint("version >= 1", name="ck_homes_version_positive"),)

    id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True)
    owner_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(120))
    version: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    geometry: Mapped[dict[str, Any]] = mapped_column(JSONB)


class VariantRow(Base):
    __tablename__ = "variants"
    __table_args__ = (CheckConstraint("version >= 1", name="ck_variants_version_positive"),)

    id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True)
    home_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("homes.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(120))
    layout: Mapped[dict[str, Any]] = mapped_column(JSONB)
    version: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class PhotoRow(Base):
    __tablename__ = "photos"

    id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True)
    home_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("homes.id", ondelete="CASCADE"), index=True
    )
    storage_key: Mapped[str] = mapped_column(String(200), unique=True)
    width: Mapped[int] = mapped_column(Integer)
    height: Mapped[int] = mapped_column(Integer)
    size_bytes: Mapped[int] = mapped_column(Integer)
    focal_35mm: Mapped[float | None] = mapped_column(Float, nullable=True)
    quality: Mapped[dict[str, Any]] = mapped_column(JSONB)
    room_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class JobRow(Base):
    __tablename__ = "reconstruction_jobs"
    __table_args__ = (
        CheckConstraint(
            "status IN ('queued', 'running', 'succeeded', 'failed')", name="ck_jobs_status"
        ),
        CheckConstraint("progress BETWEEN 0 AND 100", name="ck_jobs_progress"),
    )

    id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True)
    home_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("homes.id", ondelete="CASCADE"), index=True
    )
    status: Mapped[str] = mapped_column(String(16))
    stage: Mapped[str] = mapped_column(String(32))
    progress: Mapped[int] = mapped_column(Integer)
    request: Mapped[dict[str, Any]] = mapped_column(JSONB)
    result: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    error: Mapped[str | None] = mapped_column(String(500), nullable=True)
    attempts: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


def _job(row: JobRow) -> ReconstructionJob:
    return ReconstructionJob(
        id=row.id,
        home_id=row.home_id,
        status=row.status,  # type: ignore[arg-type]
        stage=row.stage,
        progress=row.progress,
        request=row.request,
        result=row.result,
        error=row.error,
        attempts=row.attempts,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


def _photo(row: PhotoRow) -> Photo:
    return Photo(
        id=row.id,
        home_id=row.home_id,
        storage_key=row.storage_key,
        width=row.width,
        height=row.height,
        size_bytes=row.size_bytes,
        focal_35mm=row.focal_35mm,
        quality=row.quality,
        room_id=row.room_id,
        created_at=row.created_at,
    )


def _home(row: HomeRow) -> Home:
    return Home(
        id=row.id,
        owner_id=row.owner_id,
        name=row.name,
        version=row.version,
        created_at=row.created_at,
        updated_at=row.updated_at,
        geometry=row.geometry,
    )


def _variant(row: VariantRow) -> Variant:
    return Variant(
        id=row.id,
        home_id=row.home_id,
        name=row.name,
        layout=row.layout,
        version=row.version,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


class SqlUserRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._s = session

    async def get_by_identity(self, issuer: str, subject: str) -> User | None:
        row = await self._s.scalar(
            select(UserRow).where(UserRow.issuer == issuer, UserRow.subject == subject)
        )
        if row is None:
            return None
        return User(id=row.id, issuer=row.issuer, subject=row.subject, created_at=row.created_at)

    async def get(self, user_id: UUID) -> User | None:
        row = await self._s.get(UserRow, user_id)
        if row is None:
            return None
        return User(id=row.id, issuer=row.issuer, subject=row.subject, created_at=row.created_at)

    async def delete(self, user_id: UUID) -> bool:
        result = await self._s.execute(delete(UserRow).where(UserRow.id == user_id))
        return bool(result.rowcount)  # type: ignore[attr-defined]

    async def add(self, user: User) -> None:
        self._s.add(
            UserRow(
                id=user.id, issuer=user.issuer, subject=user.subject, created_at=user.created_at
            )
        )
        await self._s.flush()


class SqlHomeRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._s = session

    async def list_for_owner(self, owner_id: UUID) -> Sequence[Home]:
        rows = await self._s.scalars(
            select(HomeRow).where(HomeRow.owner_id == owner_id).order_by(HomeRow.created_at)
        )
        return [_home(r) for r in rows]

    async def get_for_owner(self, home_id: UUID, owner_id: UUID) -> Home | None:
        row = await self._s.scalar(
            select(HomeRow).where(HomeRow.id == home_id, HomeRow.owner_id == owner_id)
        )
        return None if row is None else _home(row)

    async def add(self, home: Home) -> None:
        self._s.add(
            HomeRow(
                id=home.id,
                owner_id=home.owner_id,
                name=home.name,
                version=home.version,
                created_at=home.created_at,
                updated_at=home.updated_at,
                geometry=home.geometry,
            )
        )
        await self._s.flush()

    async def update(self, home: Home, expected_version: int) -> bool:
        result = await self._s.execute(
            update(HomeRow)
            .where(
                HomeRow.id == home.id,
                HomeRow.owner_id == home.owner_id,
                HomeRow.version == expected_version,
            )
            .values(
                name=home.name,
                version=home.version,
                updated_at=home.updated_at,
                geometry=home.geometry,
            )
        )
        return bool(result.rowcount)  # type: ignore[attr-defined]

    async def delete_for_owner(self, home_id: UUID, owner_id: UUID) -> bool:
        result = await self._s.execute(
            delete(HomeRow).where(HomeRow.id == home_id, HomeRow.owner_id == owner_id)
        )
        return bool(result.rowcount)  # type: ignore[attr-defined]


class SqlVariantRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._s = session

    async def list_for_home(self, home_id: UUID) -> Sequence[Variant]:
        rows = await self._s.scalars(
            select(VariantRow)
            .where(VariantRow.home_id == home_id)
            .order_by(VariantRow.created_at, VariantRow.id)
        )
        return [_variant(r) for r in rows]

    async def get_for_owner(self, variant_id: UUID, owner_id: UUID) -> Variant | None:
        row = await self._s.scalar(
            select(VariantRow)
            .join(HomeRow, HomeRow.id == VariantRow.home_id)
            .where(VariantRow.id == variant_id, HomeRow.owner_id == owner_id)
        )
        return None if row is None else _variant(row)

    async def add(self, variant: Variant) -> None:
        self._s.add(
            VariantRow(
                id=variant.id,
                home_id=variant.home_id,
                name=variant.name,
                layout=variant.layout,
                version=variant.version,
                created_at=variant.created_at,
                updated_at=variant.updated_at,
            )
        )
        await self._s.flush()

    async def update(self, variant: Variant, expected_version: int) -> bool:
        result = await self._s.execute(
            update(VariantRow)
            .where(VariantRow.id == variant.id, VariantRow.version == expected_version)
            .values(
                name=variant.name,
                layout=variant.layout,
                version=variant.version,
                updated_at=variant.updated_at,
            )
        )
        return bool(result.rowcount)  # type: ignore[attr-defined]

    async def delete(self, variant_id: UUID) -> None:
        await self._s.execute(delete(VariantRow).where(VariantRow.id == variant_id))


class SqlPhotoRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._s = session

    async def list_for_home(self, home_id: UUID) -> Sequence[Photo]:
        rows = await self._s.scalars(
            select(PhotoRow).where(PhotoRow.home_id == home_id).order_by(PhotoRow.created_at)
        )
        return [_photo(r) for r in rows]

    async def count_for_home(self, home_id: UUID) -> int:
        n = await self._s.scalar(
            select(func.count()).select_from(PhotoRow).where(PhotoRow.home_id == home_id)
        )
        return int(n or 0)

    async def get_for_owner(self, photo_id: UUID, owner_id: UUID) -> Photo | None:
        row = await self._s.scalar(
            select(PhotoRow)
            .join(HomeRow, HomeRow.id == PhotoRow.home_id)
            .where(PhotoRow.id == photo_id, HomeRow.owner_id == owner_id)
        )
        return None if row is None else _photo(row)

    async def add(self, photo: Photo) -> None:
        self._s.add(
            PhotoRow(
                id=photo.id,
                home_id=photo.home_id,
                storage_key=photo.storage_key,
                width=photo.width,
                height=photo.height,
                size_bytes=photo.size_bytes,
                focal_35mm=photo.focal_35mm,
                quality=photo.quality,
                room_id=photo.room_id,
                created_at=photo.created_at,
            )
        )
        await self._s.flush()

    async def delete(self, photo_id: UUID) -> None:
        await self._s.execute(delete(PhotoRow).where(PhotoRow.id == photo_id))

    async def keys_for_home(self, home_id: UUID) -> Sequence[str]:
        rows = await self._s.scalars(
            select(PhotoRow.storage_key).where(PhotoRow.home_id == home_id)
        )
        return list(rows)


class SqlJobRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._s = session

    async def add(self, job: ReconstructionJob) -> None:
        self._s.add(
            JobRow(
                id=job.id,
                home_id=job.home_id,
                status=job.status,
                stage=job.stage,
                progress=job.progress,
                request=job.request,
                result=job.result,
                error=job.error,
                attempts=job.attempts,
                created_at=job.created_at,
                updated_at=job.updated_at,
            )
        )
        await self._s.flush()

    async def get_for_owner(self, job_id: UUID, owner_id: UUID) -> ReconstructionJob | None:
        row = await self._s.scalar(
            select(JobRow)
            .join(HomeRow, HomeRow.id == JobRow.home_id)
            .where(JobRow.id == job_id, HomeRow.owner_id == owner_id)
            .execution_options(populate_existing=True)
        )
        return None if row is None else _job(row)

    async def count_active_for_home(self, home_id: UUID) -> int:
        n = await self._s.scalar(
            select(func.count())
            .select_from(JobRow)
            .where(JobRow.home_id == home_id, JobRow.status.in_(("queued", "running")))
        )
        return int(n or 0)

    async def list_for_home(self, home_id: UUID) -> Sequence[ReconstructionJob]:
        rows = await self._s.scalars(
            select(JobRow).where(JobRow.home_id == home_id).order_by(JobRow.created_at)
        )
        return [_job(r) for r in rows]


class SqlUnitOfWork:
    """One transaction per request. Rolled back on exit unless committed."""

    users: SqlUserRepository
    homes: SqlHomeRepository
    variants: SqlVariantRepository
    photos: SqlPhotoRepository
    jobs: SqlJobRepository

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._factory = session_factory

    async def __aenter__(self) -> Self:
        self._session = self._factory()
        self.users = SqlUserRepository(self._session)
        self.homes = SqlHomeRepository(self._session)
        self.variants = SqlVariantRepository(self._session)
        self.photos = SqlPhotoRepository(self._session)
        self.jobs = SqlJobRepository(self._session)
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        tb: TracebackType | None,
    ) -> None:
        try:
            await self._session.rollback()
        finally:
            await self._session.close()

    async def commit(self) -> None:
        await self._session.commit()

    async def rollback(self) -> None:
        await self._session.rollback()


class SystemClock:
    def now(self) -> datetime:
        return datetime.now(UTC)


def make_engine(url: str) -> AsyncEngine:
    return create_async_engine(url, pool_pre_ping=True, pool_size=10, max_overflow=10)


def make_session_factory(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(engine, expire_on_commit=False)
