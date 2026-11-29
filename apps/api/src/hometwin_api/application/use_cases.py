"""Use cases. Every operation on a resource takes the acting user and enforces ownership."""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from uuid import UUID

from hometwin_api.domain.errors import ConflictError, NotFoundError, VersionConflictError
from hometwin_api.domain.model import (
    Home,
    JsonDoc,
    User,
    Variant,
    empty_geometry,
    empty_layout,
    normalise_home_name,
    normalise_name,
)

from .ports import Clock, UnitOfWork
from .scenes import parse_geometry, parse_layout, repair_layout

DEFAULT_VARIANT_NAME = "Original"
MAX_VARIANTS_PER_HOME = 50


async def provision_user(uow: UnitOfWork, clock: Clock, issuer: str, subject: str) -> User:
    """Find or create the local user for an external identity (first login = sign-up)."""
    existing = await uow.users.get_by_identity(issuer, subject)
    if existing is not None:
        return existing
    user = User(id=uuid.uuid4(), issuer=issuer, subject=subject, created_at=clock.now())
    await uow.users.add(user)
    await uow.commit()
    return user


# ------------------------------------------------------------------------------- homes


async def list_homes(uow: UnitOfWork, actor: UUID) -> Sequence[Home]:
    return await uow.homes.list_for_owner(actor)


async def get_home(uow: UnitOfWork, actor: UUID, home_id: UUID) -> Home:
    home = await uow.homes.get_for_owner(home_id, actor)
    if home is None:
        raise NotFoundError("Home not found")
    return home


async def create_home(
    uow: UnitOfWork, clock: Clock, actor: UUID, name: str, geometry: object | None = None
) -> Home:
    """Create a home (empty single floor unless a geometry is given) with its first variant."""
    now = clock.now()
    home = Home(
        id=uuid.uuid4(),
        owner_id=actor,
        name=normalise_home_name(name),
        version=1,
        created_at=now,
        updated_at=now,
        geometry=parse_geometry(geometry) if geometry is not None else empty_geometry(),
    )
    await uow.homes.add(home)
    await uow.variants.add(
        Variant(
            id=uuid.uuid4(),
            home_id=home.id,
            name=DEFAULT_VARIANT_NAME,
            layout=empty_layout(),
            version=1,
            created_at=now,
            updated_at=now,
        )
    )
    await uow.commit()
    return home


async def _save_home(uow: UnitOfWork, current: Home, updated: Home, expected: int) -> Home:
    if current.version != expected:
        raise VersionConflictError("Home was modified by someone else", current.version)
    if not await uow.homes.update(updated, expected):
        await uow.rollback()
        latest = await get_home(uow, current.owner_id, current.id)
        raise VersionConflictError("Home was modified by someone else", latest.version)
    return updated


async def rename_home(
    uow: UnitOfWork, clock: Clock, actor: UUID, home_id: UUID, name: str, expected_version: int
) -> Home:
    current = await get_home(uow, actor, home_id)
    updated = await _save_home(uow, current, current.renamed(name, clock.now()), expected_version)
    await uow.commit()
    return updated


@dataclass(frozen=True, slots=True)
class GeometrySaved:
    home: Home
    repaired_variants: int


async def save_geometry(
    uow: UnitOfWork,
    clock: Clock,
    actor: UUID,
    home_id: UUID,
    document: object,
    expected_version: int,
) -> GeometrySaved:
    """Replace the home geometry. Variants are repaired to stay consistent (plan = truth)."""
    current = await get_home(uow, actor, home_id)
    geometry = parse_geometry(document)
    now = clock.now()
    updated = await _save_home(uow, current, current.with_geometry(geometry, now), expected_version)
    repaired = 0
    for variant in await uow.variants.list_for_home(home_id):
        layout, changes = repair_layout(variant.layout, geometry)
        if changes:
            repaired += 1
            await uow.variants.update(variant.updated(now, layout=layout), variant.version)
    await uow.commit()
    return GeometrySaved(updated, repaired)


async def delete_home(uow: UnitOfWork, actor: UUID, home_id: UUID) -> None:
    if not await uow.homes.delete_for_owner(home_id, actor):
        raise NotFoundError("Home not found")
    await uow.commit()


# ------------------------------------------------------------------------------- variants


async def list_variants(uow: UnitOfWork, actor: UUID, home_id: UUID) -> Sequence[Variant]:
    await get_home(uow, actor, home_id)
    return await uow.variants.list_for_home(home_id)


async def get_variant(uow: UnitOfWork, actor: UUID, variant_id: UUID) -> Variant:
    variant = await uow.variants.get_for_owner(variant_id, actor)
    if variant is None:
        raise NotFoundError("Variant not found")
    return variant


async def create_variant(
    uow: UnitOfWork,
    clock: Clock,
    actor: UUID,
    home_id: UUID,
    name: str,
    copy_from: UUID | None = None,
) -> Variant:
    """New variant of a home: empty, or a copy of an existing variant of the same home."""
    await get_home(uow, actor, home_id)
    existing = await uow.variants.list_for_home(home_id)
    if len(existing) >= MAX_VARIANTS_PER_HOME:
        raise ConflictError(f"A home can have at most {MAX_VARIANTS_PER_HOME} variants")
    layout = empty_layout()
    if copy_from is not None:
        source = next((v for v in existing if v.id == copy_from), None)
        if source is None:
            raise NotFoundError("Variant to copy not found")
        layout = source.layout
    now = clock.now()
    variant = Variant(
        id=uuid.uuid4(),
        home_id=home_id,
        name=normalise_name(name, "Variant name"),
        layout=layout,
        version=1,
        created_at=now,
        updated_at=now,
    )
    await uow.variants.add(variant)
    await uow.commit()
    return variant


async def update_variant(
    uow: UnitOfWork,
    clock: Clock,
    actor: UUID,
    variant_id: UUID,
    expected_version: int,
    *,
    name: str | None = None,
    layout: object | None = None,
) -> Variant:
    current = await get_variant(uow, actor, variant_id)
    if current.version != expected_version:
        raise VersionConflictError("Variant was modified by someone else", current.version)
    parsed: JsonDoc | None = None
    if layout is not None:
        home = await get_home(uow, actor, current.home_id)
        parsed = parse_layout(layout, home.geometry)
    updated = current.updated(clock.now(), name=name, layout=parsed)
    if not await uow.variants.update(updated, expected_version):
        await uow.rollback()
        latest = await get_variant(uow, actor, variant_id)
        raise VersionConflictError("Variant was modified by someone else", latest.version)
    await uow.commit()
    return updated


async def delete_variant(uow: UnitOfWork, actor: UUID, variant_id: UUID) -> None:
    variant = await get_variant(uow, actor, variant_id)
    if len(await uow.variants.list_for_home(variant.home_id)) <= 1:
        raise ConflictError("A home must keep at least one variant")
    await uow.variants.delete(variant_id)
    await uow.commit()
