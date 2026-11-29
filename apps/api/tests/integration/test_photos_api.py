"""Photo uploads end to end on real PostgreSQL + S3 (SeaweedFS)."""

from __future__ import annotations

import io
from typing import Any

import httpx
import pytest
from PIL import Image

from hometwin_api.application import photos as photo_cases
from tests.unit.test_images import jpeg_with_exif, textured

from .conftest import Harness


async def make_home(c: httpx.AsyncClient) -> str:
    r = await c.post("/api/v1/homes", json={"name": "Flat"})
    home_id: str = r.json()["id"]
    return home_id


async def upload(c: httpx.AsyncClient, home_id: str, data: bytes, **form: str) -> httpx.Response:
    return await c.post(
        f"/api/v1/homes/{home_id}/photos",
        files={"file": ("../../etc/passwd.jpg", data, "image/jpeg")},
        data=form,
    )


async def test_upload_list_download_delete(harness: Harness) -> None:
    async with harness.client() as c:
        await harness.login(c, "alice")
        home = await make_home(c)
        r = await upload(c, home, jpeg_with_exif(textured()), roomId="room-living")
        assert r.status_code == 201, r.text
        photo: dict[str, Any] = r.json()
        assert photo["focal35mm"] == 26
        assert photo["roomId"] == "room-living"
        assert photo["quality"]["issues"] == []

        listed = (await c.get(f"/api/v1/homes/{home}/photos")).json()
        assert [p["id"] for p in listed] == [photo["id"]]

        # The presigned URL serves the re-encoded JPEG: no EXIF/GPS, nothing of the original name.
        async with httpx.AsyncClient() as raw:
            got = await raw.get(listed[0]["url"])
        assert got.status_code == 200
        assert got.headers["content-type"] == "image/jpeg"
        assert len(Image.open(io.BytesIO(got.content)).getexif()) == 0
        assert "passwd" not in listed[0]["url"]

        assert (await c.delete(f"/api/v1/photos/{photo['id']}")).status_code == 204
        async with httpx.AsyncClient() as raw:
            gone = await raw.get(listed[0]["url"])
        assert gone.status_code == 404
        assert (await c.get(f"/api/v1/homes/{home}/photos")).json() == []


async def test_rejections_use_problem_details(harness: Harness) -> None:
    async with harness.client() as c:
        await harness.login(c, "alice")
        home = await make_home(c)
        bad = await upload(c, home, b"<svg onload=alert(1)/>")
        assert bad.status_code == 422
        assert bad.json()["errors"] == [{"code": "image/unsupported-type"}]
        empty = await upload(c, home, b"")
        assert empty.status_code == 422
        room = await upload(c, home, jpeg_with_exif(textured()), roomId="../x")
        assert room.status_code == 422


async def test_deleting_a_home_removes_its_objects(harness: Harness) -> None:
    async with harness.client() as c:
        await harness.login(c, "alice")
        home = await make_home(c)
        url = (await upload(c, home, jpeg_with_exif(textured()))).json()["url"]
        assert (await c.delete(f"/api/v1/homes/{home}")).status_code == 204
    async with httpx.AsyncClient() as raw:
        assert (await raw.get(url)).status_code == 404


async def test_no_idor_on_photos(harness: Harness) -> None:
    async with harness.client() as alice, harness.client() as bob:
        await harness.login(alice, "alice")
        await harness.login(bob, "bob")
        home = await make_home(alice)
        photo = (await upload(alice, home, jpeg_with_exif(textured()))).json()
        attempts = [
            await bob.get(f"/api/v1/homes/{home}/photos"),
            await upload(bob, home, jpeg_with_exif(textured())),
            await bob.delete(f"/api/v1/photos/{photo['id']}"),
        ]
        assert [r.status_code for r in attempts] == [404, 404, 404]
        assert len((await alice.get(f"/api/v1/homes/{home}/photos")).json()) == 1


async def test_photo_count_limit(harness: Harness, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(photo_cases, "MAX_PHOTOS_PER_HOME", 2)
    async with harness.client() as c:
        await harness.login(c, "alice")
        home = await make_home(c)
        data = jpeg_with_exif(textured((800, 600)))
        codes = [(await upload(c, home, data)).status_code for _ in range(3)]
    assert codes == [201, 201, 409]


@pytest.mark.parametrize("settings_overrides", [{"max_upload_bytes": 50_000}])
async def test_upload_size_limit(harness: Harness) -> None:
    async with harness.client() as c:
        await harness.login(c, "alice")
        home = await make_home(c)
        r = await upload(c, home, jpeg_with_exif(textured((3000, 2000))))
    assert r.status_code == 413
