import uuid

import pytest

from hometwin_api.application import photos as cases
from hometwin_api.application import use_cases
from hometwin_api.domain.errors import InvalidInputError, NotFoundError
from tests.fakes import FixedClock, MemStore, MemUow


class Processor:
    def process(self, data: bytes) -> cases.ProcessedPhoto:
        return cases.ProcessedPhoto(jpeg=b"clean", width=10, height=10, focal_35mm=None, quality={})


class Scanner:
    def __init__(self, clean: bool) -> None:
        self.clean = clean

    async def is_clean(self, data: bytes) -> bool:
        return self.clean


async def setup() -> tuple[MemUow, MemStore, uuid.UUID, uuid.UUID]:
    uow, me = MemUow(), uuid.uuid4()
    home = await use_cases.create_home(uow, FixedClock(), me, "Flat")
    return uow, MemStore(), me, home.id


async def test_upload_stores_only_processed_bytes_under_a_random_key() -> None:
    uow, store, me, home = await setup()
    photo = await cases.upload_photo(
        uow, FixedClock(), store, Processor(), Scanner(True), me, home, b"raw"
    )
    assert store.objects == {photo.storage_key: b"clean"}
    assert photo.storage_key.startswith(f"photos/{home}/")


async def test_no_orphan_object_when_the_commit_fails() -> None:
    uow, store, me, home = await setup()

    async def boom() -> None:
        raise RuntimeError("db down")

    uow.commit = boom  # type: ignore[method-assign]
    with pytest.raises(RuntimeError):
        await cases.upload_photo(
            uow, FixedClock(), store, Processor(), Scanner(True), me, home, b"raw"
        )
    assert store.objects == {}


async def test_rejections() -> None:
    uow, store, me, home = await setup()
    with pytest.raises(InvalidInputError, match="malware"):
        await cases.upload_photo(
            uow, FixedClock(), store, Processor(), Scanner(False), me, home, b"x"
        )
    with pytest.raises(InvalidInputError, match="at most"):
        await cases.upload_photo(
            uow,
            FixedClock(),
            store,
            Processor(),
            Scanner(True),
            me,
            home,
            b"x" * (cases.MAX_PHOTO_BYTES + 1),
        )
    with pytest.raises(NotFoundError):
        await cases.upload_photo(
            uow, FixedClock(), store, Processor(), Scanner(True), uuid.uuid4(), home, b"x"
        )
    assert store.objects == {}


async def test_delete_home_everywhere_removes_objects() -> None:
    uow, store, me, home = await setup()
    await cases.upload_photo(uow, FixedClock(), store, Processor(), Scanner(True), me, home, b"raw")
    await cases.delete_home_everywhere(uow, store, me, home)
    assert store.objects == {}
    with pytest.raises(NotFoundError):
        await cases.delete_home_everywhere(uow, store, me, home)
