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
    ForeignKey,
    Integer,
    String,
    UniqueConstraint,
    delete,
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

from hometwin_api.domain.model import Home, User, Variant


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


class SqlUnitOfWork:
    """One transaction per request. Rolled back on exit unless committed."""

    users: SqlUserRepository
    homes: SqlHomeRepository
    variants: SqlVariantRepository

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._factory = session_factory

    async def __aenter__(self) -> Self:
        self._session = self._factory()
        self.users = SqlUserRepository(self._session)
        self.homes = SqlHomeRepository(self._session)
        self.variants = SqlVariantRepository(self._session)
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
