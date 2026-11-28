"""Use cases. Every operation on a resource takes the acting user and enforces ownership."""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from uuid import UUID

from hometwin_api.domain.errors import NotFoundError, VersionConflictError
from hometwin_api.domain.model import Home, User, normalise_home_name

from .ports import Clock, UnitOfWork


async def provision_user(uow: UnitOfWork, clock: Clock, issuer: str, subject: str) -> User:
    """Find or create the local user for an external identity (first login = sign-up)."""
    existing = await uow.users.get_by_identity(issuer, subject)
    if existing is not None:
        return existing
    user = User(id=uuid.uuid4(), issuer=issuer, subject=subject, created_at=clock.now())
    await uow.users.add(user)
    await uow.commit()
    return user


async def list_homes(uow: UnitOfWork, actor: UUID) -> Sequence[Home]:
    return await uow.homes.list_for_owner(actor)


async def get_home(uow: UnitOfWork, actor: UUID, home_id: UUID) -> Home:
    home = await uow.homes.get_for_owner(home_id, actor)
    if home is None:
        raise NotFoundError("Home not found")
    return home


async def create_home(uow: UnitOfWork, clock: Clock, actor: UUID, name: str) -> Home:
    now = clock.now()
    home = Home(
        id=uuid.uuid4(),
        owner_id=actor,
        name=normalise_home_name(name),
        version=1,
        created_at=now,
        updated_at=now,
    )
    await uow.homes.add(home)
    await uow.commit()
    return home


async def rename_home(
    uow: UnitOfWork, clock: Clock, actor: UUID, home_id: UUID, name: str, expected_version: int
) -> Home:
    current = await get_home(uow, actor, home_id)
    if current.version != expected_version:
        raise VersionConflictError("Home was modified by someone else", current.version)
    updated = current.renamed(name, clock.now())
    if not await uow.homes.update(updated, expected_version):
        await uow.rollback()
        latest = await get_home(uow, actor, home_id)
        raise VersionConflictError("Home was modified by someone else", latest.version)
    await uow.commit()
    return updated


async def delete_home(uow: UnitOfWork, actor: UUID, home_id: UUID) -> None:
    if not await uow.homes.delete_for_owner(home_id, actor):
        raise NotFoundError("Home not found")
    await uow.commit()
