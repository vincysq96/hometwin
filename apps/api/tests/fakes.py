"""In-memory adapters implementing the application ports, for fast use-case tests."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from uuid import UUID

from hometwin_api.domain.model import Home, User, Variant


class FixedClock:
    """Deterministic clock; each call advances one second so ordering is stable."""

    def __init__(self) -> None:
        self._t = datetime(2026, 1, 1, tzinfo=UTC)

    def now(self) -> datetime:
        self._t += timedelta(seconds=1)
        return self._t


class MemUsers:
    def __init__(self) -> None:
        self.items: list[User] = []

    async def get_by_identity(self, issuer: str, subject: str) -> User | None:
        return next((u for u in self.items if (u.issuer, u.subject) == (issuer, subject)), None)

    async def add(self, user: User) -> None:
        self.items.append(user)


class MemHomes:
    def __init__(self) -> None:
        self.items: dict[UUID, Home] = {}
        self.fail_next_update = False

    async def list_for_owner(self, owner_id: UUID) -> Sequence[Home]:
        return [h for h in self.items.values() if h.owner_id == owner_id]

    async def get_for_owner(self, home_id: UUID, owner_id: UUID) -> Home | None:
        home = self.items.get(home_id)
        return home if home and home.owner_id == owner_id else None

    async def add(self, home: Home) -> None:
        self.items[home.id] = home

    async def update(self, home: Home, expected_version: int) -> bool:
        if self.fail_next_update:  # simulate a concurrent writer winning the race
            self.fail_next_update = False
            current = self.items[home.id]
            self.items[home.id] = replace(current, version=current.version + 1)
            return False
        if self.items[home.id].version != expected_version:
            return False
        self.items[home.id] = home
        return True

    async def delete_for_owner(self, home_id: UUID, owner_id: UUID) -> bool:
        if await self.get_for_owner(home_id, owner_id) is None:
            return False
        del self.items[home_id]
        return True


class MemVariants:
    def __init__(self, homes: MemHomes) -> None:
        self.items: dict[UUID, Variant] = {}
        self._homes = homes
        self.fail_next_update = False

    async def list_for_home(self, home_id: UUID) -> Sequence[Variant]:
        return sorted(
            (v for v in self.items.values() if v.home_id == home_id), key=lambda v: v.created_at
        )

    async def get_for_owner(self, variant_id: UUID, owner_id: UUID) -> Variant | None:
        v = self.items.get(variant_id)
        if v is None:
            return None
        home = self._homes.items.get(v.home_id)
        return v if home and home.owner_id == owner_id else None

    async def add(self, variant: Variant) -> None:
        self.items[variant.id] = variant

    async def update(self, variant: Variant, expected_version: int) -> bool:
        if self.fail_next_update:
            self.fail_next_update = False
            current = self.items[variant.id]
            self.items[variant.id] = replace(current, version=current.version + 1)
            return False
        if self.items[variant.id].version != expected_version:
            return False
        self.items[variant.id] = variant
        return True

    async def delete(self, variant_id: UUID) -> None:
        self.items.pop(variant_id, None)


class MemUow:
    def __init__(self) -> None:
        self.users = MemUsers()
        self.homes = MemHomes()
        self.variants = MemVariants(self.homes)
        self.commits = 0
        self.rollbacks = 0

    async def commit(self) -> None:
        self.commits += 1

    async def rollback(self) -> None:
        self.rollbacks += 1
