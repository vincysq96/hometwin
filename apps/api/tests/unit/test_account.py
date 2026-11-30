"""Account export and erasure use cases (GDPR)."""

import io
import json
import uuid
import zipfile
from datetime import UTC, datetime

import pytest

from hometwin_api.application import account, use_cases
from hometwin_api.application import photos as photo_cases
from hometwin_api.domain.errors import NotFoundError
from hometwin_api.domain.model import ReconstructionJob
from tests.fakes import FixedClock, MemStore, MemUow


class Processor:
    def process(self, data: bytes) -> photo_cases.ProcessedPhoto:
        return photo_cases.ProcessedPhoto(
            jpeg=b"\xff\xd8jpeg" + data, width=4, height=3, focal_35mm=13.0, quality={"issues": []}
        )


class Scanner:
    async def is_clean(self, data: bytes) -> bool:
        return True


async def account_with_data() -> tuple[MemUow, MemStore, uuid.UUID, uuid.UUID]:
    uow, store, clock = MemUow(), MemStore(), FixedClock()
    user = await use_cases.provision_user(uow, clock, "https://idp", "alice")
    other = await use_cases.provision_user(uow, clock, "https://idp", "bob")
    home = await use_cases.create_home(uow, clock, user.id, "Flat")
    await use_cases.create_home(uow, clock, other.id, "Bob's flat")
    await photo_cases.upload_photo(
        uow, clock, store, Processor(), Scanner(), user.id, home.id, b"1"
    )
    now = datetime(2026, 1, 1, tzinfo=UTC)
    await uow.jobs.add(
        ReconstructionJob(
            id=uuid.uuid4(),
            home_id=home.id,
            status="succeeded",
            stage="done",
            progress=100,
            request={"rooms": []},
            result={"rooms": []},
            error=None,
            attempts=1,
            created_at=now,
            updated_at=now,
        )
    )
    return uow, store, user.id, other.id


async def test_export_zip_layout() -> None:
    uow, store, me, _ = await account_with_data()
    f = await account.export_zip(uow, store, FixedClock(), me)
    with zipfile.ZipFile(io.BytesIO(f.read())) as z:
        names = sorted(z.namelist())
        doc = json.loads(z.read("account.json"))
        assert doc["format"] == "hometwin-account-export"
        assert doc["account"]["id"] == str(me)
        [home] = doc["homes"]  # Bob's home is not exported
        assert home["name"] == "Flat"
        assert home["variants"][0]["name"] == "Original"
        assert home["geometry"]["schemaVersion"] == 2
        [photo] = home["photos"]
        assert photo["focal35mm"] == 13.0
        assert z.read(photo["file"]) == b"\xff\xd8jpeg1"
        assert home["reconstructions"][0]["status"] == "succeeded"
        assert names == ["README.txt", "account.json", photo["file"]]
        assert "storage_key" not in json.dumps(doc)
        assert "photos/" + home["id"] not in json.dumps(doc)


async def test_delete_account_erases_rows_objects_and_leaves_others_alone() -> None:
    uow, store, me, other = await account_with_data()
    assert len(store.objects) == 1
    assert await account.delete_account(uow, store, me) == 1
    assert await uow.users.get(me) is None
    assert await uow.homes.list_for_owner(me) == []
    assert store.objects == {}
    assert uow.photos.items == {}
    assert uow.jobs.items == []
    assert len(await uow.homes.list_for_owner(other)) == 1
    with pytest.raises(NotFoundError):
        await account.delete_account(uow, store, me)
    with pytest.raises(NotFoundError):
        await account.export_document(uow, FixedClock(), me)
