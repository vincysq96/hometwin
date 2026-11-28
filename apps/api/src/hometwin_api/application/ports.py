"""Ports: interfaces the application layer depends on, implemented by infrastructure adapters."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime
from typing import Protocol
from uuid import UUID

from hometwin_api.domain.model import Home, User


class Clock(Protocol):
    def now(self) -> datetime: ...


class UserRepository(Protocol):
    async def get_by_identity(self, issuer: str, subject: str) -> User | None: ...
    async def add(self, user: User) -> None: ...


class HomeRepository(Protocol):
    async def list_for_owner(self, owner_id: UUID) -> Sequence[Home]: ...

    async def get_for_owner(self, home_id: UUID, owner_id: UUID) -> Home | None:
        """Return the home only if it belongs to owner_id (authorisation lives in the query)."""
        ...

    async def add(self, home: Home) -> None: ...

    async def update(self, home: Home, expected_version: int) -> bool:
        """Persist if the stored version equals expected_version; False otherwise."""
        ...

    async def delete_for_owner(self, home_id: UUID, owner_id: UUID) -> bool: ...


class UnitOfWork(Protocol):
    @property
    def users(self) -> UserRepository: ...
    @property
    def homes(self) -> HomeRepository: ...

    async def commit(self) -> None: ...
    async def rollback(self) -> None: ...
