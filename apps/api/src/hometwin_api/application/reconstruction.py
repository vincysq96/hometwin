"""Start and read reconstruction jobs. The heavy lifting happens in the worker (ADR 0005)."""

from __future__ import annotations

import uuid
from typing import Any
from uuid import UUID

from hometwin_api.domain.errors import ConflictError, InvalidInputError, NotFoundError
from hometwin_api.domain.model import ReconstructionJob

from .ports import Clock, JobQueue, UnitOfWork
from .use_cases import get_home

MAX_ACTIVE_JOBS_PER_HOME = 2
MAX_PHOTOS_PER_ROOM = 4


async def start_reconstruction(
    uow: UnitOfWork,
    clock: Clock,
    queue: JobQueue,
    actor: UUID,
    home_id: UUID,
    rooms: list[dict[str, Any]],
) -> ReconstructionJob:
    """Validate the request (photos must belong to this home), persist the job, enqueue it.

    `rooms` is already shape-validated by the HTTP layer: ref, name, type, optional text
    dimensions, up to four photo ids in capture order.
    """
    await get_home(uow, actor, home_id)
    if await uow.jobs.count_active_for_home(home_id) >= MAX_ACTIVE_JOBS_PER_HOME:
        raise ConflictError("A reconstruction is already running for this home")
    owned = {str(p.id): p for p in await uow.photos.list_for_home(home_id)}
    refs: set[str] = set()
    for r in rooms:
        if r["ref"] in refs:
            raise InvalidInputError(f"Duplicate room reference {r['ref']}")
        refs.add(r["ref"])
        if len(r["photoIds"]) > MAX_PHOTOS_PER_ROOM:
            raise InvalidInputError(f"At most {MAX_PHOTOS_PER_ROOM} photos per room")
        for pid in r["photoIds"]:
            if pid not in owned:
                # Same answer for foreign and missing photos (no existence oracle).
                raise NotFoundError("Photo not found")
    now = clock.now()
    job = ReconstructionJob(
        id=uuid.uuid4(),
        home_id=home_id,
        status="queued",
        stage="queued",
        progress=0,
        request={"version": 1, "rooms": rooms},
        result=None,
        error=None,
        attempts=0,
        created_at=now,
        updated_at=now,
    )
    await uow.jobs.add(job)
    await uow.commit()
    queue.enqueue_reconstruction(job.id)
    return job


async def start_plan_reading(
    uow: UnitOfWork,
    clock: Clock,
    queue: JobQueue,
    actor: UUID,
    home_id: UUID,
    photo_id: UUID,
    *,
    use_model: bool,
) -> ReconstructionJob:
    """Read a floor-plan drawing (M8): one uploaded picture of this home; same job table."""
    await get_home(uow, actor, home_id)
    if await uow.jobs.count_active_for_home(home_id) >= MAX_ACTIVE_JOBS_PER_HOME:
        raise ConflictError("A reconstruction is already running for this home")
    owned = {p.id for p in await uow.photos.list_for_home(home_id)}
    if photo_id not in owned:
        raise NotFoundError("Photo not found")
    now = clock.now()
    job = ReconstructionJob(
        id=uuid.uuid4(),
        home_id=home_id,
        status="queued",
        stage="queued",
        progress=0,
        request={"version": 2, "kind": "plan", "photoId": str(photo_id), "useModel": use_model},
        result=None,
        error=None,
        attempts=0,
        created_at=now,
        updated_at=now,
    )
    await uow.jobs.add(job)
    await uow.commit()
    queue.enqueue_reconstruction(job.id)
    return job


async def get_reconstruction(uow: UnitOfWork, actor: UUID, job_id: UUID) -> ReconstructionJob:
    job = await uow.jobs.get_for_owner(job_id, actor)
    if job is None:
        raise NotFoundError("Reconstruction not found")
    return job
