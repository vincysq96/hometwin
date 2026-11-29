"""Scene document validation and repair, on top of the shared scene schema package."""

from __future__ import annotations

import copy
from dataclasses import asdict

from hometwin_api.domain.errors import InvalidInputError
from hometwin_api.domain.model import JsonDoc
from hometwin_scene_schema import (
    SceneValidationError,
    SchemaVersionError,
    migrate_to_latest,
    validate_geometry,
    validate_variant,
)

MAX_ISSUES = 50


def _invalid(what: str, exc: SceneValidationError) -> InvalidInputError:
    return InvalidInputError(
        f"The {what} document is invalid", [asdict(i) for i in exc.issues[:MAX_ISSUES]]
    )


def parse_geometry(doc: object) -> JsonDoc:
    """Migrate an untrusted geometry document to the latest version and validate it fully."""
    try:
        migrated = migrate_to_latest(doc)
        validate_geometry(migrated)
    except SchemaVersionError as exc:
        raise InvalidInputError(str(exc)) from exc
    except SceneValidationError as exc:
        raise _invalid("geometry", exc) from exc
    return migrated


def parse_layout(doc: object, geometry: JsonDoc) -> JsonDoc:
    """Migrate and validate a variant layout, including references into the home geometry."""
    try:
        migrated = migrate_to_latest(doc)
        validate_variant(migrated, validate_geometry(geometry))
    except SchemaVersionError as exc:
        raise InvalidInputError(str(exc)) from exc
    except SceneValidationError as exc:
        raise _invalid("layout", exc) from exc
    return migrated


def repair_layout(layout: JsonDoc, geometry: JsonDoc) -> tuple[JsonDoc, int]:
    """Make a layout consistent with (new) geometry: the plan is the source of truth.

    - furniture on a floor that no longer exists is removed;
    - a room link to a removed room is dropped (the item stays where it is);
    - material assignments to removed rooms/walls are removed.
    Returns the repaired copy and the number of changes.
    """
    floors = {f["id"] for f in geometry["floors"]}
    rooms = {r["id"] for f in geometry["floors"] for r in f["rooms"]}
    walls = {w["id"] for f in geometry["floors"] for w in f["walls"]}
    out = copy.deepcopy(layout)
    changes = 0
    furniture = []
    for item in out["furniture"]:
        if item["floorId"] not in floors:
            changes += 1
            continue
        if "roomId" in item and item["roomId"] not in rooms:
            del item["roomId"]
            changes += 1
        furniture.append(item)
    out["furniture"] = furniture
    materials = []
    for m in out["materials"]:
        known = m["targetId"] in (walls if m["targetKind"] == "wall" else rooms)
        if known:
            materials.append(m)
        else:
            changes += 1
    out["materials"] = materials
    return out, changes
