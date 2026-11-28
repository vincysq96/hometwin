"""SQLAlchemy ORM mapping, repositories and unit of work (PostgreSQL)."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, datetime
from types import TracebackType
from typing import Self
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
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from hometwin_api.domain.model import Home, User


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


def _home(row: HomeRow) -> Home:
    return Home(
        id=row.id,
        owner_id=row.owner_id,
        name=row.name,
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
            .values(name=home.name, version=home.version, updated_at=home.updated_at)
        )
        return bool(result.rowcount)  # type: ignore[attr-defined]

    async def delete_for_owner(self, home_id: UUID, owner_id: UUID) -> bool:
        result = await self._s.execute(
            delete(HomeRow).where(HomeRow.id == home_id, HomeRow.owner_id == owner_id)
        )
        return bool(result.rowcount)  # type: ignore[attr-defined]


class SqlUnitOfWork:
    """One transaction per request. Rolled back on exit unless committed."""

    users: SqlUserRepository
    homes: SqlHomeRepository

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._factory = session_factory

    async def __aenter__(self) -> Self:
        self._session = self._factory()
        self.users = SqlUserRepository(self._session)
        self.homes = SqlHomeRepository(self._session)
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
