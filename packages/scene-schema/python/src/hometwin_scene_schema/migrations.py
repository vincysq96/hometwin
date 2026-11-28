"""Stepwise schema migrations. Mirrors packages/scene-schema/src/migrations.ts."""

from __future__ import annotations

from collections.abc import Callable, Mapping
from types import MappingProxyType
from typing import Any

CURRENT_SCHEMA_VERSION = 1

Migration = Callable[[dict[str, Any]], dict[str, Any]]


class SchemaVersionError(ValueError):
    """The document's schemaVersion is missing, invalid, unsupported or not migratable."""


# Steps keyed by the version they upgrade FROM. Empty while only v1 exists.
DEFAULT_MIGRATIONS: Mapping[int, Migration] = MappingProxyType({})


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
