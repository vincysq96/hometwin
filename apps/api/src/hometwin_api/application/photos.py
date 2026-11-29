"""Photo use cases. Ownership is enforced on every call; storage objects follow the DB rows."""

from __future__ import annotations

import re
import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any, Protocol
from uuid import UUID

from hometwin_api.domain.errors import ConflictError, InvalidInputError, NotFoundError
from hometwin_api.domain.model import MAX_PHOTOS_PER_HOME, Photo

from .ports import Clock, ObjectStore, UnitOfWork
from .use_cases import get_home

MAX_PHOTO_BYTES = 15 * 1024 * 1024
_ROOM_ID = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


@dataclass(frozen=True, slots=True)
class ProcessedPhoto:
    jpeg: bytes
    width: int
    height: int
    focal_35mm: float | None
    quality: dict[str, Any]


class ImageProcessor(Protocol):
    def process(self, data: bytes) -> ProcessedPhoto:
        """Decode, validate and re-encode. Raises InvalidInputError for unacceptable files."""
        ...


class Scanner(Protocol):
    async def is_clean(self, data: bytes) -> bool: ...


async def upload_photo(
    uow: UnitOfWork,
    clock: Clock,
    store: ObjectStore,
    processor: ImageProcessor,
    scanner: Scanner,
    actor: UUID,
    home_id: UUID,
    data: bytes,
    room_id: str | None = None,
) -> Photo:
    await get_home(uow, actor, home_id)
    if len(data) > MAX_PHOTO_BYTES:
        raise InvalidInputError(f"A photo can be at most {MAX_PHOTO_BYTES // (1024 * 1024)} MB")
    if room_id is not None and not _ROOM_ID.match(room_id):
        raise InvalidInputError("Invalid room id")
    if await uow.photos.count_for_home(home_id) >= MAX_PHOTOS_PER_HOME:
        raise ConflictError(f"A home can have at most {MAX_PHOTOS_PER_HOME} photos")
    if not await scanner.is_clean(data):
        raise InvalidInputError("The file was rejected by the malware scanner")
    processed = processor.process(data)
    photo = Photo(
        id=uuid.uuid4(),
        home_id=home_id,
        # Random key: nothing user-controlled (file names) ever reaches storage.
        storage_key=f"photos/{home_id}/{uuid.uuid4().hex}.jpg",
        width=processed.width,
        height=processed.height,
        size_bytes=len(processed.jpeg),
        focal_35mm=processed.focal_35mm,
        quality=processed.quality,
        room_id=room_id,
        created_at=clock.now(),
    )
    await store.put(photo.storage_key, processed.jpeg, "image/jpeg")
    try:
        await uow.photos.add(photo)
        await uow.commit()
    except Exception:
        await store.delete_many([photo.storage_key])  # no orphaned objects
        raise
    return photo


async def list_photos(uow: UnitOfWork, actor: UUID, home_id: UUID) -> Sequence[Photo]:
    await get_home(uow, actor, home_id)
    return await uow.photos.list_for_home(home_id)


async def get_photo(uow: UnitOfWork, actor: UUID, photo_id: UUID) -> Photo:
    photo = await uow.photos.get_for_owner(photo_id, actor)
    if photo is None:
        raise NotFoundError("Photo not found")
    return photo


async def delete_photo(uow: UnitOfWork, store: ObjectStore, actor: UUID, photo_id: UUID) -> None:
    photo = await get_photo(uow, actor, photo_id)
    await uow.photos.delete(photo.id)
    await uow.commit()
    await store.delete_many([photo.storage_key])


async def delete_home_everywhere(
    uow: UnitOfWork, store: ObjectStore, actor: UUID, home_id: UUID
) -> None:
    """Delete a home, its rows (cascade) and every stored object (GDPR: nothing left behind)."""
    await get_home(uow, actor, home_id)
    keys = list(await uow.photos.keys_for_home(home_id))
    if not await uow.homes.delete_for_owner(home_id, actor):
        raise NotFoundError("Home not found")
    await uow.commit()
    await store.delete_many(keys)
