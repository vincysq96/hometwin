"""Domain rules and use cases, tested with in-memory adapters (no database)."""

import uuid
from collections.abc import Sequence
from dataclasses import replace
from datetime import UTC, datetime
from uuid import UUID

import pytest

from hometwin_api.application import use_cases
from hometwin_api.domain.errors import InvalidInputError, NotFoundError, VersionConflictError
from hometwin_api.domain.model import Home, User, normalise_home_name
from hometwin_api.interfaces.http.problems import ApiProblem
from hometwin_api.interfaces.http.routers.auth import safe_return_to
from hometwin_api.interfaces.http.routers.homes import parse_if_match


class FixedClock:
    def now(self) -> datetime:
        return datetime(2026, 1, 1, tzinfo=UTC)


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
        self.items[home.id] = home
        return True

    async def delete_for_owner(self, home_id: UUID, owner_id: UUID) -> bool:
        if await self.get_for_owner(home_id, owner_id) is None:
            return False
        del self.items[home_id]
        return True


class MemUow:
    def __init__(self) -> None:
        self.users = MemUsers()
        self.homes = MemHomes()
        self.commits = 0
        self.rollbacks = 0

    async def commit(self) -> None:
        self.commits += 1

    async def rollback(self) -> None:
        self.rollbacks += 1


@pytest.mark.parametrize(
    ("raw", "expected"), [("  Casa  ", "Casa"), ("Café", "Café"), ("a" * 120, "a" * 120)]
)
def test_normalise_home_name_ok(raw: str, expected: str) -> None:
    assert normalise_home_name(raw) == expected


@pytest.mark.parametrize(
    "raw", ["", "   ", "a" * 121, "bad\u0000name", "rtl" + chr(0x202E) + "override"]
)
def test_normalise_home_name_rejects(raw: str) -> None:
    with pytest.raises(InvalidInputError):
        normalise_home_name(raw)


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        (None, "/"),
        ("/homes/1", "/homes/1"),
        ("https://evil.test", "/"),
        ("//evil.test", "/"),
        ("/\\evil.test", "/"),
        ("homes", "/"),
        ("/a\nb", "/"),
        ("/" + "a" * 600, "/"),
    ],
)
def test_safe_return_to(value: str | None, expected: str) -> None:
    assert safe_return_to(value) == expected


@pytest.mark.parametrize(("header", "version"), [('"3"', 3), ('W/"7"', 7), (' "1" ', 1)])
def test_parse_if_match(header: str, version: int) -> None:
    assert parse_if_match(header) == version


@pytest.mark.parametrize(
    ("header", "status"), [(None, 428), ("3", 400), ('"a"', 400), ('"1", "2"', 400)]
)
def test_parse_if_match_errors(header: str | None, status: int) -> None:
    with pytest.raises(ApiProblem) as exc:
        parse_if_match(header)
    assert exc.value.status == status


async def test_provision_user_is_idempotent() -> None:
    uow = MemUow()
    first = await use_cases.provision_user(uow, FixedClock(), "iss", "sub")
    again = await use_cases.provision_user(uow, FixedClock(), "iss", "sub")
    assert first == again
    assert len(uow.users.items) == 1


async def test_home_lifecycle_and_ownership() -> None:
    uow, clock = MemUow(), FixedClock()
    alice, bob = uuid.uuid4(), uuid.uuid4()
    home = await use_cases.create_home(uow, clock, alice, " My flat ")
    assert home.name == "My flat"
    assert home.version == 1
    assert [h.id for h in await use_cases.list_homes(uow, alice)] == [home.id]
    assert await use_cases.list_homes(uow, bob) == []
    with pytest.raises(NotFoundError):
        await use_cases.get_home(uow, bob, home.id)
    with pytest.raises(NotFoundError):
        await use_cases.rename_home(uow, clock, bob, home.id, "x", 1)
    with pytest.raises(NotFoundError):
        await use_cases.delete_home(uow, bob, home.id)

    renamed = await use_cases.rename_home(uow, clock, alice, home.id, "Renamed", 1)
    assert (renamed.name, renamed.version) == ("Renamed", 2)
    with pytest.raises(VersionConflictError) as exc:
        await use_cases.rename_home(uow, clock, alice, home.id, "Stale", 1)
    assert exc.value.current_version == 2

    await use_cases.delete_home(uow, alice, home.id)
    with pytest.raises(NotFoundError):
        await use_cases.get_home(uow, alice, home.id)


async def test_rename_race_lost_reports_conflict() -> None:
    uow, clock = MemUow(), FixedClock()
    alice = uuid.uuid4()
    home = await use_cases.create_home(uow, clock, alice, "Home")
    uow.homes.fail_next_update = True
    with pytest.raises(VersionConflictError) as exc:
        await use_cases.rename_home(uow, clock, alice, home.id, "New", 1)
    assert exc.value.current_version == 2
    assert uow.rollbacks == 1
