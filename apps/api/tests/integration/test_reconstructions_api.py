"""Reconstruction jobs over HTTP: start, read, SSE progress, validation, IDOR."""

from __future__ import annotations

import json

import httpx
from sqlalchemy import text

from tests.unit.test_images import jpeg_with_exif, textured

from .conftest import Harness


async def home_with_photos(c: httpx.AsyncClient, n: int = 4) -> tuple[str, list[str]]:
    home = (await c.post("/api/v1/homes", json={"name": "Flat"})).json()["id"]
    ids = []
    for _ in range(n):
        r = await c.post(
            f"/api/v1/homes/{home}/photos",
            files={"file": ("p.jpg", jpeg_with_exif(textured((800, 600))), "image/jpeg")},
        )
        ids.append(r.json()["id"])
    return home, ids


def body(photo_ids: list[str], **room: object) -> dict[str, object]:
    return {
        "rooms": [
            {
                "ref": "r1",
                "name": "Living",
                "type": "living",
                "height": 2.7,
                "photoIds": photo_ids,
                **room,
            }
        ]
    }


async def test_start_read_and_stream_progress(harness: Harness) -> None:
    async with harness.client() as c:
        await harness.login(c, "alice")
        home, photos = await home_with_photos(c)
        r = await c.post(f"/api/v1/homes/{home}/reconstructions", json=body(photos))
        assert r.status_code == 202, r.text
        job = r.json()
        assert job["status"] == "queued"
        assert harness.queue.jobs == [job["id"]]
        assert r.headers["location"] == f"/api/v1/reconstructions/{job['id']}"

        got = (await c.get(f"/api/v1/reconstructions/{job['id']}")).json()
        assert got["progress"] == 0

        # Simulate the worker finishing, then follow the SSE stream to its terminal event.
        result = {"version": 1, "rooms": [{"ref": "r1"}]}
        async with harness.container.engine.begin() as conn:
            await conn.execute(
                text(
                    "UPDATE reconstruction_jobs SET status='succeeded', stage='done', progress=100, result=CAST(:r AS jsonb) WHERE id=:id"
                ),
                {"r": json.dumps(result), "id": job["id"]},
            )
        async with c.stream("GET", f"/api/v1/reconstructions/{job['id']}/events") as s:
            assert s.headers["content-type"].startswith("text/event-stream")
            events = [
                line async for line in s.aiter_lines() if line.startswith(("event:", "data:"))
            ]
        assert events[0] == "event: done"
        assert json.loads(events[1].removeprefix("data: "))["result"] == result


async def test_furniture_flag_reaches_the_worker_request(harness: Harness) -> None:
    async with harness.client() as c:
        await harness.login(c, "alice")
        home, photos = await home_with_photos(c, 1)
        url = f"/api/v1/homes/{home}/reconstructions"
        assert (await c.post(url, json=body(photos, detectFurniture="maybe"))).status_code == 422
        r = await c.post(url, json=body(photos, detectFurniture=True))
        assert r.status_code == 202, r.text
        r2 = await c.post(url, json=body(photos))
        async with harness.container.engine.connect() as conn:
            rows = (
                await conn.execute(
                    text("SELECT id, request FROM reconstruction_jobs WHERE id IN (:a, :b)"),
                    {"a": r.json()["id"], "b": r2.json()["id"]},
                )
            ).all()
        flags = {str(i): req["rooms"][0]["detectFurniture"] for i, req in rows}
        assert flags == {r.json()["id"]: True, r2.json()["id"]: False}


async def test_validation_and_limits(harness: Harness) -> None:
    async with harness.client() as c:
        await harness.login(c, "alice")
        home, photos = await home_with_photos(c, 1)
        url = f"/api/v1/homes/{home}/reconstructions"
        assert (await c.post(url, json={"rooms": []})).status_code == 422
        assert (await c.post(url, json=body(photos, height=50))).status_code == 422
        assert (await c.post(url, json=body(photos, ref="../x"))).status_code == 422
        too_many = body(photos * 5)
        assert (await c.post(url, json=too_many)).status_code == 422
        dup = {"rooms": [body(photos)["rooms"][0], body(photos)["rooms"][0]]}  # type: ignore[index]
        assert (await c.post(url, json=dup)).status_code == 422
        unknown = body(["00000000-0000-4000-8000-000000000000"])
        assert (await c.post(url, json=unknown)).status_code == 404
        assert (await c.post(url, json=body(photos))).status_code == 202
        assert (await c.post(url, json=body(photos))).status_code == 202
        third = await c.post(url, json=body(photos))
        assert third.status_code == 409  # at most 2 active jobs per home


async def test_no_idor_on_jobs_or_foreign_photos(harness: Harness) -> None:
    async with harness.client() as alice, harness.client() as bob:
        await harness.login(alice, "alice")
        await harness.login(bob, "bob")
        a_home, a_photos = await home_with_photos(alice, 1)
        b_home, _ = await home_with_photos(bob, 0)
        job = (
            await alice.post(f"/api/v1/homes/{a_home}/reconstructions", json=body(a_photos))
        ).json()
        assert (await bob.get(f"/api/v1/reconstructions/{job['id']}")).status_code == 404
        assert (await bob.get(f"/api/v1/reconstructions/{job['id']}/events")).status_code == 404
        assert (
            await bob.post(f"/api/v1/homes/{a_home}/reconstructions", json=body([]))
        ).status_code == 404
        # Bob cannot point his own job at Alice's photos.
        steal = await bob.post(f"/api/v1/homes/{b_home}/reconstructions", json=body(a_photos))
        assert steal.status_code == 404


async def test_plan_reading_is_queued_for_an_own_picture(harness: Harness) -> None:
    async with harness.client() as c:
        await harness.login(c, "alice")
        assert (await c.get("/api/v1/features")).json() == {"planModel": False}
        home, photos = await home_with_photos(c, 1)
        r = await c.post(
            f"/api/v1/homes/{home}/plan-readings", json={"photoId": photos[0], "useModel": True}
        )
        assert r.status_code == 202, r.text
        job = r.json()
        assert harness.queue.jobs == [job["id"]]
        async with harness.container.engine.connect() as conn:
            request = (
                await conn.execute(
                    text("SELECT request FROM reconstruction_jobs WHERE id = :id"),
                    {"id": job["id"]},
                )
            ).scalar_one()
        # The model is off on this installation: the request never asks for it.
        assert request == {"version": 2, "kind": "plan", "photoId": photos[0], "useModel": False}
        assert (await c.get(f"/api/v1/reconstructions/{job['id']}")).json()["status"] == "queued"
        # Someone else's picture, or a bad body.
        await harness.login(c, "bob")
        other = (await c.post("/api/v1/homes", json={"name": "Mine"})).json()["id"]
        r = await c.post(f"/api/v1/homes/{other}/plan-readings", json={"photoId": photos[0]})
        assert r.status_code == 404
        r = await c.post(f"/api/v1/homes/{other}/plan-readings", json={"photo": photos[0]})
        assert r.status_code == 422


async def test_plan_model_flag_follows_the_configuration(
    harness: Harness, settings_overrides: dict[str, object]
) -> None:
    del settings_overrides
    async with harness.client() as c:
        await harness.login(c, "alice")
        home, photos = await home_with_photos(c, 1)
        harness.container.settings.plan_model = "anthropic"
        assert (await c.get("/api/v1/features")).json() == {"planModel": True}
        r = await c.post(
            f"/api/v1/homes/{home}/plan-readings", json={"photoId": photos[0], "useModel": True}
        )
        assert r.status_code == 202
        async with harness.container.engine.connect() as conn:
            request = (
                await conn.execute(text("SELECT request FROM reconstruction_jobs"))
            ).scalar_one()
        assert request["useModel"] is True
