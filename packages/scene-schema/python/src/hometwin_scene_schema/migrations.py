"""Stepwise schema migrations. Mirrors packages/scene-schema/src/migrations.ts."""

from __future__ import annotations

from collections.abc import Callable, Mapping
from types import MappingProxyType
from typing import Any

CURRENT_SCHEMA_VERSION = 2

Migration = Callable[[dict[str, Any]], dict[str, Any]]


class SchemaVersionError(ValueError):
    """The document's schemaVersion is missing, invalid, unsupported or not migratable."""


def _room_v1_to_v2(room: dict[str, Any]) -> dict[str, Any]:
    out = {k: v for k, v in room.items() if k != "ceilingHeight"}
    h = room.get("ceilingHeight")
    h = h if isinstance(h, (int, float)) and not isinstance(h, bool) else 2.7
    out["ceiling"] = {"planes": [{"a": 0, "b": 0, "c": h}], "preset": {"kind": "flat", "height": h}}
    return out


def _geometry_v1_to_v2(geometry: dict[str, Any]) -> dict[str, Any]:
    raw = geometry.get("floors")
    floors: list[Any] = raw if isinstance(raw, list) else []
    return {
        **geometry,
        "schemaVersion": 2,
        "floors": [
            {
                **f,
                "rooms": [_room_v1_to_v2(r) for r in f["rooms"]]
                if isinstance(f.get("rooms"), list)
                else f.get("rooms"),
            }
            if isinstance(f, dict)
            else f
            for f in floors
        ],
    }


def migrate_v1_to_v2(doc: dict[str, Any]) -> dict[str, Any]:
    """v1 → v2 (M6, ADR 0017). Mirrors migrateV1toV2 in migrations.ts."""
    if "geometry" in doc or "variant" in doc:
        out = {**doc, "schemaVersion": 2}
        if isinstance(doc.get("geometry"), dict):
            out["geometry"] = _geometry_v1_to_v2(doc["geometry"])
        if isinstance(doc.get("variant"), dict):
            out["variant"] = {**doc["variant"], "schemaVersion": 2}
        return out
    if "floors" in doc:
        return _geometry_v1_to_v2(doc)
    return {**doc, "schemaVersion": 2}


# Steps keyed by the version they upgrade FROM.
DEFAULT_MIGRATIONS: Mapping[int, Migration] = MappingProxyType({1: migrate_v1_to_v2})


def migrate_to_latest(
    document: object,
    migrations: Mapping[int, Migration] = DEFAULT_MIGRATIONS,
    target: int = CURRENT_SCHEMA_VERSION,
) -> dict[str, Any]:
    if not isinstance(document, dict):
        raise SchemaVersionError("Document must be a JSON object")
    doc: dict[str, Any] = dict(document)
    version = doc.get("schemaVersion")
    # bool is a subclass of int: exclude it explicitly.
    if not isinstance(version, int) or isinstance(version, bool) or version < 1:
        raise SchemaVersionError('Document has no valid integer "schemaVersion"')
    if version > target:
        raise SchemaVersionError(
            f"Document schemaVersion {version} is newer than supported version {target}"
        )
    while version < target:
        step = migrations.get(version)
        if step is None:
            raise SchemaVersionError(f"No migration registered from schemaVersion {version}")
        doc = step(doc)
        produced = doc.get("schemaVersion")
        if produced != version + 1:
            raise SchemaVersionError(
                f"Migration from {version} must produce schemaVersion {version + 1}, got {produced}"
            )
        version += 1
    return doc
