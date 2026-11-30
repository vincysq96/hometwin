"""Geometry and variant endpoints on real PostgreSQL: persistence round-trip, validation,
concurrency, repair, IDOR and payload limits."""

from __future__ import annotations

import copy
import json
from pathlib import Path
from typing import Any

import httpx
import pytest

from hometwin_scene_schema.migrations import migrate_to_latest

from .conftest import Harness

FIXTURE = (
    Path(__file__).resolve().parents[4] / "packages/scene-schema/fixtures/valid/three-rooms.json"
)


@pytest.fixture
def scene() -> dict[str, Any]:
    # The shared fixture is a v1 document; the API stores the current version (v2).
    return migrate_to_latest(json.loads(FIXTURE.read_text("utf8")))


async def make_home(c: httpx.AsyncClient) -> dict[str, Any]:
    r = await c.post("/api/v1/homes", json={"name": "Flat"})
    assert r.status_code == 201
    body: dict[str, Any] = r.json()
    return body


async def test_scene_round_trip_is_byte_identical(harness: Harness, scene: dict[str, Any]) -> None:
    """Save geometry + layout, read them back: identical documents (M1 acceptance at API level)."""
    async with harness.client() as c:
        await harness.login(c, "alice")
        home = await make_home(c)
        g = await c.get(f"/api/v1/homes/{home['id']}/geometry")
        assert g.status_code == 200
        assert g.json()["geometry"]["floors"][0]["walls"] == []
        put = await c.put(
            f"/api/v1/homes/{home['id']}/geometry",
            json=scene["geometry"],
            headers={"If-Match": g.headers["etag"]},
        )
        assert put.status_code == 200, put.text
        assert put.headers["etag"] == '"2"'

        variants = (await c.get(f"/api/v1/homes/{home['id']}/variants")).json()
        assert [v["name"] for v in variants] == ["Original"]
        vid = variants[0]["id"]
        patch = await c.patch(
            f"/api/v1/variants/{vid}",
            json={"layout": scene["variant"]},
            headers={"If-Match": '"1"'},
        )
        assert patch.status_code == 200, patch.text

        geometry = (await c.get(f"/api/v1/homes/{home['id']}/geometry")).json()["geometry"]
        layout = (await c.get(f"/api/v1/variants/{vid}")).json()["layout"]
    assert json.dumps(geometry, sort_keys=True) == json.dumps(scene["geometry"], sort_keys=True)
    assert json.dumps(layout, sort_keys=True) == json.dumps(scene["variant"], sort_keys=True)


async def test_invalid_documents_are_rejected_with_issue_codes(
    harness: Harness, scene: dict[str, Any]
) -> None:
    async with harness.client() as c:
        await harness.login(c, "alice")
        home = await make_home(c)
        bad = copy.deepcopy(scene["geometry"])
        bad["floors"][0]["openings"][0]["offset"] = 99
        r = await c.put(
            f"/api/v1/homes/{home['id']}/geometry", json=bad, headers={"If-Match": '"1"'}
        )
        assert r.status_code == 422
        assert r.headers["content-type"] == "application/problem+json"
        assert r.json()["errors"][0]["code"] == "integrity/opening-out-of-wall"

        vid = (await c.get(f"/api/v1/homes/{home['id']}/variants")).json()[0]["id"]
        # layout referencing rooms that the (empty) geometry does not have
        r = await c.patch(
            f"/api/v1/variants/{vid}",
            json={"layout": scene["variant"]},
            headers={"If-Match": '"1"'},
        )
        assert r.status_code == 422
        codes = {e["code"] for e in r.json()["errors"]}
        assert "integrity/unknown-room" in codes
        empty = await c.patch(f"/api/v1/variants/{vid}", json={}, headers={"If-Match": '"1"'})
        assert empty.status_code == 422


async def test_geometry_conflicts_and_variant_repair(
    harness: Harness, scene: dict[str, Any]
) -> None:
    async with harness.client() as c:
        await harness.login(c, "alice")
        home = await make_home(c)
        url = f"/api/v1/homes/{home['id']}/geometry"
        assert (await c.put(url, json=scene["geometry"])).status_code == 428
        await c.put(url, json=scene["geometry"], headers={"If-Match": '"1"'})
        vid = (await c.get(f"/api/v1/homes/{home['id']}/variants")).json()[0]["id"]
        await c.patch(
            f"/api/v1/variants/{vid}",
            json={"layout": scene["variant"]},
            headers={"If-Match": '"1"'},
        )
        stale = await c.put(url, json=scene["geometry"], headers={"If-Match": '"1"'})
        assert stale.status_code == 412
        assert stale.headers["etag"] == '"2"'

        smaller = copy.deepcopy(scene["geometry"])
        smaller["floors"][0]["rooms"] = smaller["floors"][0]["rooms"][1:]
        r = await c.put(url, json=smaller, headers={"If-Match": '"2"'})
        assert r.json()["repairedVariants"] == 1
        layout = (await c.get(f"/api/v1/variants/{vid}")).json()["layout"]
        sofa = next(f for f in layout["furniture"] if f["id"] == "f-sofa")
        assert "roomId" not in sofa


async def test_variants_crud(harness: Harness, scene: dict[str, Any]) -> None:
    async with harness.client() as c:
        await harness.login(c, "alice")
        home = await make_home(c)
        base = f"/api/v1/homes/{home['id']}/variants"
        original = (await c.get(base)).json()[0]
        created = await c.post(base, json={"name": "Industrial", "copyFrom": original["id"]})
        assert created.status_code == 201
        assert created.headers["location"].endswith(created.json()["id"])
        vid = created.json()["id"]
        renamed = await c.patch(
            f"/api/v1/variants/{vid}", json={"name": "Loft"}, headers={"If-Match": '"1"'}
        )
        assert renamed.json()["name"] == "Loft"
        listed = (await c.get(base)).json()
        assert [v["name"] for v in listed] == ["Original", "Loft"]
        assert listed[1]["furnitureCount"] == 0
        assert (await c.delete(f"/api/v1/variants/{vid}")).status_code == 204
        last = await c.delete(f"/api/v1/variants/{original['id']}")
        assert last.status_code == 409
        assert last.json()["type"] == "urn:hometwin:problem:conflict"
        # deleting the home cascades to its variants
        assert (await c.delete(f"/api/v1/homes/{home['id']}")).status_code == 204
        assert (await c.get(f"/api/v1/variants/{original['id']}")).status_code == 404


async def test_no_idor_on_geometry_and_variants(harness: Harness, scene: dict[str, Any]) -> None:
    async with harness.client() as alice, harness.client() as bob:
        await harness.login(alice, "alice")
        await harness.login(bob, "bob")
        home = await make_home(alice)
        vid = (await alice.get(f"/api/v1/homes/{home['id']}/variants")).json()[0]["id"]
        attempts = [
            await bob.get(f"/api/v1/homes/{home['id']}/geometry"),
            await bob.put(
                f"/api/v1/homes/{home['id']}/geometry",
                json=scene["geometry"],
                headers={"If-Match": '"1"'},
            ),
            await bob.get(f"/api/v1/homes/{home['id']}/variants"),
            await bob.post(f"/api/v1/homes/{home['id']}/variants", json={"name": "x"}),
            await bob.get(f"/api/v1/variants/{vid}"),
            await bob.patch(
                f"/api/v1/variants/{vid}", json={"name": "x"}, headers={"If-Match": '"1"'}
            ),
            await bob.delete(f"/api/v1/variants/{vid}"),
        ]
        assert [r.status_code for r in attempts] == [404] * len(attempts)
        # copyFrom cannot pull a layout out of someone else's home either
        bob_home = await make_home(bob)
        steal = await bob.post(
            f"/api/v1/homes/{bob_home['id']}/variants", json={"name": "x", "copyFrom": vid}
        )
        assert steal.status_code == 404
        g = await alice.get(f"/api/v1/homes/{home['id']}/geometry")
        assert g.json()["version"] == 1


@pytest.mark.parametrize("settings_overrides", [{"max_body_bytes": 4096}])
async def test_request_body_limit(harness: Harness) -> None:
    async with harness.client() as c:
        await harness.login(c, "alice")
        home = await make_home(c)
        big = {"schemaVersion": 1, "floors": [], "pad": "x" * 10_000}
        r = await c.put(
            f"/api/v1/homes/{home['id']}/geometry", json=big, headers={"If-Match": '"1"'}
        )
        assert r.status_code == 413
        assert r.json()["type"] == "urn:hometwin:problem:payload-too-large"

        async def chunks():  # no Content-Length: streamed body must be counted too
            for _ in range(10):
                yield b"x" * 1000

        streamed = await c.put(
            f"/api/v1/homes/{home['id']}/geometry",
            content=chunks(),
            headers={"If-Match": '"1"', "Content-Type": "application/json"},
        )
        assert streamed.status_code == 413


def _valid_fixture(name: str) -> dict[str, Any]:
    data: dict[str, Any] = json.loads((FIXTURE.parent / name).read_text("utf8"))
    return data


async def test_v1_documents_are_stored_migrated_and_v2_round_trips(harness: Harness) -> None:
    """Old clients (v1) keep working: the API stores the migrated v2 document. A v2 home with two
    floors, a stair, an attic ceiling, beams and a skylight round-trips byte-identical."""
    v1, v2 = _valid_fixture("three-rooms.json"), _valid_fixture("v2-two-floors-attic.json")
    async with harness.client() as c:
        await harness.login(c, "alice")
        home = await make_home(c)
        url = f"/api/v1/homes/{home['id']}/geometry"
        r = await c.put(url, json=v1["geometry"], headers={"If-Match": '"1"'})
        assert r.status_code == 200, r.text
        stored = (await c.get(url)).json()["geometry"]
        assert stored == migrate_to_latest(v1["geometry"])
        assert stored["floors"][0]["rooms"][0]["ceiling"]["preset"] == {
            "kind": "flat",
            "height": 2.7,
        }
        r = await c.put(url, json=v2["geometry"], headers={"If-Match": '"2"'})
        assert r.status_code == 200, r.text
        back = (await c.get(url)).json()["geometry"]
    assert json.dumps(back, sort_keys=True) == json.dumps(v2["geometry"], sort_keys=True)
