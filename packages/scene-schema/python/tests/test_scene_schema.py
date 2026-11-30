import copy
import json
from pathlib import Path
from typing import Any

import pytest

from hometwin_scene_schema import (
    SceneValidationError,
    SchemaVersionError,
    migrate_to_latest,
    parse_scene,
    validate_geometry,
    validate_scene,
    validate_variant,
)
from hometwin_scene_schema.migrations import Migration

FIXTURES = Path(__file__).resolve().parents[2] / "fixtures"
VALID = sorted((FIXTURES / "valid").glob("*.json"))
INVALID = sorted((FIXTURES / "invalid").glob("*.json"))


def load(path: Path) -> Any:
    return json.loads(path.read_text("utf8"))


def test_fixtures_present() -> None:
    assert len(VALID) >= 3
    assert len(INVALID) >= 10


@pytest.mark.parametrize("path", VALID, ids=lambda p: p.name)
def test_valid_fixture(path: Path) -> None:
    validate_scene(load(path))


@pytest.mark.parametrize("path", INVALID, ids=lambda p: p.name)
def test_invalid_fixture_reports_expected_code(path: Path) -> None:
    case = load(path)
    with pytest.raises(SceneValidationError) as exc:
        validate_scene(case["document"])
    assert case["expect"] in {i.code for i in exc.value.issues}


@pytest.fixture
def scene() -> dict[str, Any]:
    data: dict[str, Any] = load(FIXTURES / "valid" / "three-rooms.json")
    return data


def test_geometry_alone(scene: dict[str, Any]) -> None:
    geometry = validate_geometry(scene["geometry"])
    assert geometry.floors[0].walls[0].height == pytest.approx(2.7)


def test_geometry_integrity_error(scene: dict[str, Any]) -> None:
    broken = copy.deepcopy(scene["geometry"])
    broken["floors"][0]["openings"][0]["wallId"] = "missing"
    with pytest.raises(SceneValidationError):
        validate_geometry(broken)


def test_geometry_structural_error() -> None:
    with pytest.raises(SceneValidationError) as exc:
        validate_geometry({"schemaVersion": 1})
    assert exc.value.issues[0].code == "schema/required"


def test_variant_references(scene: dict[str, Any]) -> None:
    geometry = validate_geometry(scene["geometry"])
    variant = copy.deepcopy(scene["variant"])
    variant["furniture"][0]["floorId"] = "unknown"
    validate_variant(variant)  # structurally fine
    with pytest.raises(SceneValidationError):
        validate_variant(variant, geometry)
    validate_variant(scene["variant"], geometry)


def test_variant_structural_error() -> None:
    with pytest.raises(SceneValidationError):
        validate_variant({"schemaVersion": 1, "furniture": "nope", "materials": []})


def test_null_is_rejected_like_ajv(scene: dict[str, Any]) -> None:
    # Pydantic alone would accept None for optional fields; JSON Schema must not.
    scene["variant"]["furniture"][0]["roomId"] = None
    with pytest.raises(SceneValidationError):
        validate_scene(scene)


def test_numeric_strings_are_rejected(scene: dict[str, Any]) -> None:
    scene["geometry"]["floors"][0]["walls"][0]["height"] = "2.7"
    with pytest.raises(SceneValidationError):
        validate_scene(scene)


def test_parse_scene(scene: dict[str, Any]) -> None:
    assert parse_scene(scene).schemaVersion == 2  # v1 fixtures are migrated on read
    with pytest.raises(SceneValidationError) as exc:
        parse_scene({"schemaVersion": 99})
    assert "newer" in exc.value.issues[0].message


# Migration mechanism, exercised with an injected chain (production registry is empty in v1).
CHAIN: dict[int, Migration] = {
    1: lambda d: {**d, "schemaVersion": 2, "renamed": d.get("old")},
    2: lambda d: {**d, "schemaVersion": 3},
}


def test_migrate_current_returns_copy() -> None:
    doc = {"schemaVersion": 2, "a": 1}
    out = migrate_to_latest(doc)
    assert out == doc
    assert out is not doc


def test_migrate_chain() -> None:
    assert migrate_to_latest({"schemaVersion": 1, "old": "x"}, CHAIN, 3) == {
        "schemaVersion": 3,
        "old": "x",
        "renamed": "x",
    }


@pytest.mark.parametrize("doc", [None, [], "s", 3])
def test_migrate_rejects_non_objects(doc: object) -> None:
    with pytest.raises(SchemaVersionError):
        migrate_to_latest(doc)


@pytest.mark.parametrize(
    "doc", [{}, {"schemaVersion": "1"}, {"schemaVersion": 0}, {"schemaVersion": True}]
)
def test_migrate_rejects_bad_versions(doc: dict[str, Any]) -> None:
    with pytest.raises(SchemaVersionError, match="schemaVersion"):
        migrate_to_latest(doc)


def test_migrate_missing_step() -> None:
    with pytest.raises(SchemaVersionError, match="No migration"):
        migrate_to_latest({"schemaVersion": 1}, {}, 2)


def test_migrate_wrong_output_version() -> None:
    with pytest.raises(SchemaVersionError, match="must produce"):
        migrate_to_latest({"schemaVersion": 1}, {1: lambda d: {**d, "schemaVersion": 5}}, 2)


def test_migrate_v1_to_v2_ceiling_and_documents() -> None:
    room = {"id": "r", "name": "R", "type": "other", "outline": [], "ceilingHeight": 2.4}
    geometry = {"schemaVersion": 1, "floors": [{"id": "f", "rooms": [room], "walls": []}]}
    out = migrate_to_latest(geometry)
    migrated = out["floors"][0]["rooms"][0]
    assert out["schemaVersion"] == 2
    assert "ceilingHeight" not in migrated
    assert migrated["ceiling"] == {
        "planes": [{"a": 0, "b": 0, "c": 2.4}],
        "preset": {"kind": "flat", "height": 2.4},
    }
    assert room["ceilingHeight"] == 2.4  # input untouched
    scene = migrate_to_latest(
        {
            "schemaVersion": 1,
            "geometry": geometry,
            "variant": {"schemaVersion": 1, "furniture": [], "materials": []},
        }
    )
    assert (scene["geometry"]["schemaVersion"], scene["variant"]["schemaVersion"]) == (2, 2)
    assert migrate_to_latest({"schemaVersion": 1, "furniture": [], "materials": []}) == {
        "schemaVersion": 2,
        "furniture": [],
        "materials": [],
    }
