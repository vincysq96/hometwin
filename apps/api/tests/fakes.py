"""In-memory adapters implementing the application ports, for fast use-case tests."""

from __future__ import annotations

from collections.abc import Callable, Sequence
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from uuid import UUID

from hometwin_api.domain.model import Home, Photo, ReconstructionJob, User, Variant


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
        self.on_delete: Callable[[UUID], None] | None = None  # emulates FK cascades

    async def get_by_identity(self, issuer: str, subject: str) -> User | None:
        return next((u for u in self.items if (u.issuer, u.subject) == (issuer, subject)), None)

    async def add(self, user: User) -> None:
        self.items.append(user)

    async def get(self, user_id: UUID) -> User | None:
        return next((u for u in self.items if u.id == user_id), None)

    async def delete(self, user_id: UUID) -> bool:
        before = len(self.items)
        self.items = [u for u in self.items if u.id != user_id]
        if self.on_delete and before != len(self.items):
            self.on_delete(user_id)
        return before != len(self.items)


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
        self.photos = MemPhotos(self.homes)
        self.jobs = MemJobs()
        self.users.on_delete = self._cascade
        self.commits = 0
        self.rollbacks = 0

    def _cascade(self, user_id: UUID) -> None:
        gone = {h for h, home in self.homes.items.items() if home.owner_id == user_id}
        for h in gone:
            self.homes.items.pop(h)
        self.variants.items = {
            k: v for k, v in self.variants.items.items() if v.home_id not in gone
        }
        self.photos.items = {k: p for k, p in self.photos.items.items() if p.home_id not in gone}
        self.jobs.items = [j for j in self.jobs.items if j.home_id not in gone]

    async def commit(self) -> None:
        self.commits += 1

    async def rollback(self) -> None:
        self.rollbacks += 1


class MemPhotos:
    def __init__(self, homes: MemHomes) -> None:
        self.items: dict[UUID, Photo] = {}
        self._homes = homes

    async def list_for_home(self, home_id: UUID) -> Sequence[Photo]:
        return [p for p in self.items.values() if p.home_id == home_id]

    async def count_for_home(self, home_id: UUID) -> int:
        return len(await self.list_for_home(home_id))

    async def get_for_owner(self, photo_id: UUID, owner_id: UUID) -> Photo | None:
        p = self.items.get(photo_id)
        home = self._homes.items.get(p.home_id) if p else None
        return p if home and home.owner_id == owner_id else None

    async def add(self, photo: Photo) -> None:
        self.items[photo.id] = photo

    async def delete(self, photo_id: UUID) -> None:
        self.items.pop(photo_id, None)

    async def keys_for_home(self, home_id: UUID) -> Sequence[str]:
        return [p.storage_key for p in await self.list_for_home(home_id)]


class MemStore:
    def __init__(self) -> None:
        self.objects: dict[str, bytes] = {}

    async def put(self, key: str, data: bytes, content_type: str) -> None:
        self.objects[key] = data

    async def delete_many(self, keys: Sequence[str]) -> None:
        for k in keys:
            self.objects.pop(k, None)

    def presign_get(self, key: str) -> str:
        return f"https://store.test/{key}"

    async def get(self, key: str) -> bytes:
        return self.objects[key]


class MemJobs:
    def __init__(self) -> None:
        self.items: list[ReconstructionJob] = []

    async def add(self, job: ReconstructionJob) -> None:
        self.items.append(job)

    async def get_for_owner(self, job_id: UUID, owner_id: UUID) -> ReconstructionJob | None:
        return next((j for j in self.items if j.id == job_id), None)

    async def count_active_for_home(self, home_id: UUID) -> int:
        return sum(
            1 for j in self.items if j.home_id == home_id and j.status in ("queued", "running")
        )

    async def list_for_home(self, home_id: UUID) -> Sequence[ReconstructionJob]:
        return [j for j in self.items if j.home_id == home_id]
