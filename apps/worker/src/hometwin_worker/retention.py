"""Photo retention: deletes uploaded photos older than HOMETWIN_PHOTO_RETENTION_DAYS (0 = keep).

Rooms and furniture already added to a plan do not depend on the photos, so deleting old photos
never changes a home. Objects are deleted before rows: if storage fails, the rows stay and the next
run retries (a missing object is not an error); a photo is never left in storage without a row
that lets its owner find and delete it.
"""

from __future__ import annotations

import logging
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Protocol

log = logging.getLogger("hometwin.worker.retention")
BATCH = 500


@dataclass(frozen=True, slots=True)
class ExpiredPhoto:
    id: str
    storage_key: str


class PhotoIndex(Protocol):
    def expired(self, before: datetime, limit: int) -> Sequence[ExpiredPhoto]: ...
    def delete(self, photo_ids: Sequence[str]) -> None: ...


class ObjectDeleter(Protocol):
    def delete(self, keys: Sequence[str]) -> None: ...


def purge_expired_photos(
    index: PhotoIndex, objects: ObjectDeleter, now: datetime, days: int, batch: int = BATCH
) -> int:
    """Delete photos uploaded more than `days` days before `now`; returns how many."""
    if days <= 0:
        return 0
    cutoff = now - timedelta(days=days)
    total = 0
    while True:
        expired = list(index.expired(cutoff, batch))
        if not expired:
            break
        objects.delete([p.storage_key for p in expired])
        index.delete([p.id for p in expired])
        total += len(expired)
        if len(expired) < batch:
            break
    if total:
        log.info("photos_purged", extra={"count": total, "retention_days": days})
    return total
