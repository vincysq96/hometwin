"""Account export and erasure over HTTP, against real Postgres, Valkey and SeaweedFS."""

from __future__ import annotations

import io
import json
import zipfile

import httpx

from tests.unit.test_images import jpeg_with_exif, textured

from .conftest import Harness


async def test_export_then_delete_account(harness: Harness) -> None:
    async with harness.client() as alice, harness.client() as bob, httpx.AsyncClient() as raw:
        await harness.login(alice, "alice")
        await harness.login(bob, "bob")
        home = (await alice.post("/api/v1/homes", json={"name": "Flat"})).json()["id"]
        photo = await alice.post(
            f"/api/v1/homes/{home}/photos",
            files={"file": ("p.jpg", jpeg_with_exif(textured((800, 600))), "image/jpeg")},
        )
        assert photo.status_code == 201, photo.text
        bob_home = (await bob.post("/api/v1/homes", json={"name": "Bob"})).json()["id"]

        # Export: a ZIP with the JSON document and the stored (clean) photo.
        r = await alice.get("/api/v1/account/export")
        assert r.status_code == 200
        assert r.headers["content-type"] == "application/zip"
        assert r.headers["cache-control"] == "no-store"
        assert r.headers["content-disposition"].startswith('attachment; filename="hometwin-export-')
        with zipfile.ZipFile(io.BytesIO(r.content)) as z:
            doc = json.loads(z.read("account.json"))
            [h] = doc["homes"]
            assert h["id"] == home
            jpeg = z.read(h["photos"][0]["file"])
            assert jpeg[:2] == b"\xff\xd8"
            assert b"Exif" not in jpeg[:200]  # metadata was stripped at upload
        url = (await alice.get(f"/api/v1/homes/{home}/photos")).json()[0]["url"]
        assert (await raw.get(url)).status_code == 200

        # Erasure needs the CSRF token and the exact confirmation phrase.
        token = alice.headers.pop("X-CSRF-Token")
        no_csrf = await alice.request(
            "DELETE", "/api/v1/account", json={"confirm": "delete my account"}
        )
        assert no_csrf.status_code == 403
        alice.headers["X-CSRF-Token"] = token
        wrong = await alice.request("DELETE", "/api/v1/account", json={"confirm": "yes"})
        assert wrong.status_code == 422
        gone = await alice.request(
            "DELETE", "/api/v1/account", json={"confirm": "delete my account"}
        )
        assert gone.status_code == 204

        # Session revoked, photo deleted from object storage, Bob untouched.
        assert (await alice.get("/api/v1/homes")).status_code == 401
        assert (await raw.get(url)).status_code == 404
        assert [x["id"] for x in (await bob.get("/api/v1/homes")).json()] == [bob_home]

        # Signing in again starts an empty account.
        await harness.login(alice, "alice")
        assert (await alice.get("/api/v1/homes")).json() == []
