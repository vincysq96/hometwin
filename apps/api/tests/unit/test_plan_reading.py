"""Starting a floor-plan reading (M8) with in-memory fakes: the API checks without Docker."""

import uuid

import pytest

from hometwin_api.application import photos as photo_cases
from hometwin_api.application import reconstruction as cases
from hometwin_api.application import use_cases
from hometwin_api.domain.errors import ConflictError, NotFoundError
from tests.fakes import FixedClock, MemStore, MemUow


class Processor:
    def process(self, data: bytes) -> photo_cases.ProcessedPhoto:
        return photo_cases.ProcessedPhoto(
            jpeg=b"clean", width=10, height=10, focal_35mm=None, quality={}
        )


class Scanner:
    async def is_clean(self, data: bytes) -> bool:
        return True


class Queue:
    def __init__(self) -> None:
        self.jobs: list[uuid.UUID] = []

    def enqueue_reconstruction(self, job_id: uuid.UUID) -> None:
        self.jobs.append(job_id)


async def setup() -> tuple[MemUow, Queue, uuid.UUID, uuid.UUID, uuid.UUID]:
    uow, me = MemUow(), uuid.uuid4()
    home = await use_cases.create_home(uow, FixedClock(), me, "Flat")
    photo = await photo_cases.upload_photo(
        uow, FixedClock(), MemStore(), Processor(), Scanner(), me, home.id, b"raw"
    )
    return uow, Queue(), me, home.id, photo.id


async def test_queues_a_plan_job_for_a_drawing_of_this_home() -> None:
    uow, queue, me, home, photo = await setup()
    job = await cases.start_plan_reading(uow, FixedClock(), queue, me, home, photo, use_model=True)
    assert job.status == "queued"
    assert job.request == {"version": 2, "kind": "plan", "photoId": str(photo), "useModel": True}
    assert queue.jobs == [job.id]
    assert uow.jobs.items == [job]


async def test_refuses_another_home_drawing_or_home() -> None:
    uow, queue, me, home, photo = await setup()
    stranger = uuid.uuid4()
    with pytest.raises(NotFoundError):
        await cases.start_plan_reading(
            uow, FixedClock(), queue, stranger, home, photo, use_model=False
        )
    with pytest.raises(NotFoundError, match="Photo"):
        await cases.start_plan_reading(
            uow, FixedClock(), queue, me, home, uuid.uuid4(), use_model=False
        )
    assert queue.jobs == []


async def test_limits_the_jobs_running_at_once() -> None:
    uow, queue, me, home, photo = await setup()
    for _ in range(cases.MAX_ACTIVE_JOBS_PER_HOME):
        await cases.start_plan_reading(uow, FixedClock(), queue, me, home, photo, use_model=False)
    with pytest.raises(ConflictError):
        await cases.start_plan_reading(uow, FixedClock(), queue, me, home, photo, use_model=False)
