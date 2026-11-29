"""Account data export and erasure (GDPR art. 15, 17, 20).

The export is a ZIP with one JSON document (every home, its geometry, variants, photo metadata and
reconstruction jobs) plus the stored photos. Erasure deletes every home (with its variants, photos,
jobs and stored objects), the local user and all its sessions. The identity at the OIDC provider is
not ours: the provider's own account console handles it (docs/operations.md).
"""

from __future__ import annotations

import json
import zipfile
from datetime import datetime
from tempfile import SpooledTemporaryFile
from typing import IO, Any
from uuid import UUID

from hometwin_api.domain.errors import NotFoundError

from .ports import Clock, ObjectStore, UnitOfWork

EXPORT_FORMAT = "hometwin-account-export"
EXPORT_VERSION = 1
SPOOL_LIMIT = 32 * 1024 * 1024  # larger exports spill to a temporary file


def _ts(value: datetime) -> str:
    return value.isoformat()


async def export_document(uow: UnitOfWork, clock: Clock, actor: UUID) -> dict[str, Any]:
    """Everything stored about the user, as JSON (photos referenced by their path in the ZIP)."""
    user = await uow.users.get(actor)
    if user is None:
        raise NotFoundError("Account not found")
    homes = []
    for home in await uow.homes.list_for_owner(actor):
        variants = await uow.variants.list_for_home(home.id)
        photos = await uow.photos.list_for_home(home.id)
        jobs = await uow.jobs.list_for_home(home.id)
        homes.append(
            {
                "id": str(home.id),
                "name": home.name,
                "createdAt": _ts(home.created_at),
                "updatedAt": _ts(home.updated_at),
                "geometry": home.geometry,
                "variants": [
                    {
                        "id": str(v.id),
                        "name": v.name,
                        "createdAt": _ts(v.created_at),
                        "updatedAt": _ts(v.updated_at),
                        "layout": v.layout,
                    }
                    for v in variants
                ],
                "photos": [
                    {
                        "id": str(p.id),
                        "file": f"photos/{p.id}.jpg",
                        "roomId": p.room_id,
                        "width": p.width,
                        "height": p.height,
                        "focal35mm": p.focal_35mm,
                        "quality": p.quality,
                        "createdAt": _ts(p.created_at),
                    }
                    for p in photos
                ],
                "reconstructions": [
                    {
                        "id": str(j.id),
                        "status": j.status,
                        "request": j.request,
                        "result": j.result,
                        "createdAt": _ts(j.created_at),
                    }
                    for j in jobs
                ],
            }
        )
    return {
        "format": EXPORT_FORMAT,
        "version": EXPORT_VERSION,
        "exportedAt": _ts(clock.now()),
        "account": {"id": str(user.id), "createdAt": _ts(user.created_at)},
        "homes": homes,
    }


async def export_zip(uow: UnitOfWork, store: ObjectStore, clock: Clock, actor: UUID) -> IO[bytes]:
    """The export as a ZIP file object, positioned at its start."""
    document = await export_document(uow, clock, actor)
    out: IO[bytes] = SpooledTemporaryFile(max_size=SPOOL_LIMIT)  # noqa: SIM115 - returned open
    with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_DEFLATED) as z:
        z.writestr("account.json", json.dumps(document, indent=2, ensure_ascii=False))
        for home in await uow.homes.list_for_owner(actor):
            for p in await uow.photos.list_for_home(home.id):
                # Photos are already JPEG: store them without recompressing.
                z.writestr(f"photos/{p.id}.jpg", await store.get(p.storage_key), zipfile.ZIP_STORED)
        z.writestr(
            "README.txt",
            "HomeTwin account export.\n"
            "account.json: homes, geometry (scene schema v1), variants, photo metadata and\n"
            "reconstruction results. photos/: the stored photos (re-encoded, without metadata).\n",
        )
    out.seek(0)
    return out


async def delete_account(uow: UnitOfWork, store: ObjectStore, actor: UUID) -> int:
    """Erase the account: homes (cascade: variants, photos, jobs), stored objects, the user row.
    Returns the number of homes deleted. Sessions are revoked by the caller (HTTP layer)."""
    keys: list[str] = []
    homes = list(await uow.homes.list_for_owner(actor))
    for home in homes:
        keys.extend(await uow.photos.keys_for_home(home.id))
    if not await uow.users.delete(actor):  # FK cascades remove homes and everything below
        raise NotFoundError("Account not found")
    await uow.commit()
    # Objects go after the commit: a failure leaves orphans (no personal link left), never
    # rows pointing at missing photos.
    await store.delete_many(keys)
    return len(homes)
