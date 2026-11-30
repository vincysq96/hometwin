"""Geometry/variant use cases and scene repair, with in-memory adapters."""

import copy
import json
import uuid
from pathlib import Path
from typing import Any

import pytest

from hometwin_api.application import use_cases
from hometwin_api.application.scenes import parse_geometry, parse_layout, repair_layout
from hometwin_api.domain.errors import (
    ConflictError,
    InvalidInputError,
    NotFoundError,
    VersionConflictError,
)
from hometwin_scene_schema.migrations import migrate_to_latest
from tests.fakes import FixedClock, MemUow

FIXTURE = (
    Path(__file__).resolve().parents[4] / "packages/scene-schema/fixtures/valid/three-rooms.json"
)


@pytest.fixture
def scene() -> dict[str, Any]:
    # The shared fixture is a v1 document; the API stores the current version (v2).
    return migrate_to_latest(json.loads(FIXTURE.read_text("utf8")))


def test_parse_geometry_accepts_valid_and_rejects_invalid(scene: dict[str, Any]) -> None:
    assert parse_geometry(scene["geometry"]) == scene["geometry"]
    broken = copy.deepcopy(scene["geometry"])
    broken["floors"][0]["openings"][0]["wallId"] = "nope"
    with pytest.raises(InvalidInputError) as exc:
        parse_geometry(broken)
    assert exc.value.issues[0]["code"] == "integrity/unknown-wall"
    with pytest.raises(InvalidInputError, match="newer"):
        parse_geometry({"schemaVersion": 9})


def test_parse_layout_checks_references(scene: dict[str, Any]) -> None:
    assert parse_layout(scene["variant"], scene["geometry"]) == scene["variant"]
    bad = copy.deepcopy(scene["variant"])
    bad["furniture"][0]["roomId"] = "ghost"
    with pytest.raises(InvalidInputError) as exc:
        parse_layout(bad, scene["geometry"])
    assert exc.value.issues[0]["code"] == "integrity/unknown-room"
    with pytest.raises(InvalidInputError):
        parse_layout({"schemaVersion": 0}, scene["geometry"])


def test_repair_layout_after_geometry_change(scene: dict[str, Any]) -> None:
    geometry = copy.deepcopy(scene["geometry"])
    geometry["floors"][0]["rooms"] = [
        r for r in geometry["floors"][0]["rooms"] if r["id"] != "room-living"
    ]
    geometry["floors"][0]["walls"] = [
        w for w in geometry["floors"][0]["walls"] if w["id"] != "w-south"
    ]
    geometry["floors"][0]["openings"] = [
        o for o in geometry["floors"][0]["openings"] if o["wallId"] != "w-south"
    ]
    layout = copy.deepcopy(scene["variant"])
    layout["furniture"].append({**layout["furniture"][0], "id": "f-elsewhere", "floorId": "gone"})
    repaired, changes = repair_layout(layout, geometry)
    assert changes == 4  # sofa room link, removed floor item, 2 materials
    sofa = next(f for f in repaired["furniture"] if f["id"] == "f-sofa")
    assert "roomId" not in sofa
    assert all(f["id"] != "f-elsewhere" for f in repaired["furniture"])
    assert repaired["materials"] == []
    assert layout["furniture"][0]["roomId"] == "room-living"  # input untouched
    assert repair_layout(scene["variant"], scene["geometry"]) == (scene["variant"], 0)


async def test_create_home_has_empty_geometry_and_a_default_variant() -> None:
    uow, clock, me = MemUow(), FixedClock(), uuid.uuid4()
    home = await use_cases.create_home(uow, clock, me, "Flat")
    assert home.geometry["floors"][0]["walls"] == []
    variants = await use_cases.list_variants(uow, me, home.id)
    assert [v.name for v in variants] == ["Original"]


async def test_save_geometry_versions_and_repairs(scene: dict[str, Any]) -> None:
    uow, clock, me = MemUow(), FixedClock(), uuid.uuid4()
    home = await use_cases.create_home(uow, clock, me, "Flat", scene["geometry"])
    variant = (await use_cases.list_variants(uow, me, home.id))[0]
    variant = await use_cases.update_variant(uow, clock, me, variant.id, 1, layout=scene["variant"])
    geometry = copy.deepcopy(scene["geometry"])
    geometry["floors"][0]["rooms"].pop(0)  # living room removed
    saved = await use_cases.save_geometry(uow, clock, me, home.id, geometry, 1)
    assert saved.home.version == 2
    assert saved.repaired_variants == 1
    fixed = await use_cases.get_variant(uow, me, variant.id)
    assert fixed.version == variant.version + 1
    with pytest.raises(VersionConflictError) as exc:
        await use_cases.save_geometry(uow, clock, me, home.id, geometry, 1)
    assert exc.value.current_version == 2
    uow.homes.fail_next_update = True
    with pytest.raises(VersionConflictError):
        await use_cases.save_geometry(uow, clock, me, home.id, geometry, 2)
    assert uow.rollbacks == 1


async def test_variants_lifecycle_and_rules(scene: dict[str, Any]) -> None:
    uow, clock, me, other = MemUow(), FixedClock(), uuid.uuid4(), uuid.uuid4()
    home = await use_cases.create_home(uow, clock, me, "Flat", scene["geometry"])
    original = (await use_cases.list_variants(uow, me, home.id))[0]
    original = await use_cases.update_variant(
        uow, clock, me, original.id, 1, layout=scene["variant"]
    )
    copy_v = await use_cases.create_variant(uow, clock, me, home.id, " Scandi ", original.id)
    assert copy_v.name == "Scandi"
    assert copy_v.layout == original.layout
    renamed = await use_cases.update_variant(uow, clock, me, copy_v.id, 1, name="Japandi")
    assert (renamed.name, renamed.version) == ("Japandi", 2)
    with pytest.raises(VersionConflictError):
        await use_cases.update_variant(uow, clock, me, copy_v.id, 1, name="stale")
    uow.variants.fail_next_update = True
    with pytest.raises(VersionConflictError):
        await use_cases.update_variant(uow, clock, me, copy_v.id, 2, name="race")
    with pytest.raises(NotFoundError):
        await use_cases.create_variant(uow, clock, me, home.id, "x", uuid.uuid4())
    # ownership: another user sees nothing
    for call in (
        use_cases.get_variant(uow, other, copy_v.id),
        use_cases.list_variants(uow, other, home.id),
        use_cases.create_variant(uow, clock, other, home.id, "x"),
        use_cases.delete_variant(uow, other, copy_v.id),
    ):
        with pytest.raises(NotFoundError):
            await call
    await use_cases.delete_variant(uow, me, copy_v.id)
    with pytest.raises(ConflictError):
        await use_cases.delete_variant(uow, me, original.id)


async def test_variant_limit() -> None:
    uow, clock, me = MemUow(), FixedClock(), uuid.uuid4()
    home = await use_cases.create_home(uow, clock, me, "Flat")
    for i in range(use_cases.MAX_VARIANTS_PER_HOME - 1):
        await use_cases.create_variant(uow, clock, me, home.id, f"v{i}")
    with pytest.raises(ConflictError):
        await use_cases.create_variant(uow, clock, me, home.id, "one too many")
