"""Validation entry points.

Structural validation uses the very same JSON Schema file as the TypeScript (Ajv) side, through
`jsonschema`, so both runtimes accept and reject exactly the same documents (Pydantic alone would,
for instance, accept `null` for optional fields). The generated Pydantic models then give typed
access, and the integrity checks enforce semantic invariants.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from functools import cache
from importlib.resources import files
from typing import Any

from jsonschema import Draft202012Validator
from jsonschema.exceptions import ValidationError

from .generated.models_v2 import HomeGeometry, HomeScene, VariantLayout
from .integrity import IntegrityIssue, check_geometry_integrity, check_variant_integrity
from .migrations import SchemaVersionError, migrate_to_latest


@dataclass(frozen=True, slots=True)
class ValidationIssue:
    path: str
    message: str
    code: str


class SceneValidationError(ValueError):
    def __init__(self, issues: list[ValidationIssue]) -> None:
        super().__init__(f"{len(issues)} validation issue(s)")
        self.issues = issues


@cache
def _schema() -> dict[str, Any]:
    resource = files("hometwin_scene_schema.generated").joinpath("scene.v2.schema.json")
    schema: dict[str, Any] = json.loads(resource.read_text("utf8"))
    return schema


@cache
def _validator(definition: str | None) -> Draft202012Validator:
    schema = _schema()
    if definition is not None:
        schema = {"$ref": f"#/$defs/{definition}", "$defs": schema["$defs"]}
    Draft202012Validator.check_schema(schema)
    return Draft202012Validator(schema)


def _pointer(error: ValidationError) -> str:
    return "/" + "/".join(str(p) for p in error.absolute_path)


def _structural(doc: object, definition: str | None) -> list[ValidationIssue]:
    errors = sorted(
        _validator(definition).iter_errors(doc), key=lambda e: [str(p) for p in e.absolute_path]
    )
    return [ValidationIssue(_pointer(e), e.message, f"schema/{e.validator}") for e in errors]


def _integrity(issues: list[IntegrityIssue], prefix: str = "") -> list[ValidationIssue]:
    return [ValidationIssue(f"{prefix}{i.path}", i.message, f"integrity/{i.code}") for i in issues]


def _latest(doc: object) -> dict[str, Any]:
    """Older documents are migrated first (stored data is never rewritten in place)."""
    try:
        return migrate_to_latest(doc)
    except SchemaVersionError as exc:
        raise SceneValidationError(
            [ValidationIssue("/schemaVersion", str(exc), "version")]
        ) from exc


def validate_geometry(doc: object) -> HomeGeometry:
    doc = _latest(doc)
    if issues := _structural(doc, "HomeGeometry"):
        raise SceneValidationError(issues)
    geometry = HomeGeometry.model_validate(doc)
    if issues := _integrity(check_geometry_integrity(geometry)):
        raise SceneValidationError(issues)
    return geometry


def validate_variant(doc: object, geometry: HomeGeometry | None = None) -> VariantLayout:
    doc = _latest(doc)
    if issues := _structural(doc, "VariantLayout"):
        raise SceneValidationError(issues)
    variant = VariantLayout.model_validate(doc)
    if geometry is not None and (issues := _integrity(check_variant_integrity(geometry, variant))):
        raise SceneValidationError(issues)
    return variant


def validate_scene(doc: object) -> HomeScene:
    doc = _latest(doc)
    if issues := _structural(doc, None):
        raise SceneValidationError(issues)
    scene = HomeScene.model_validate(doc)
    issues = _integrity(check_geometry_integrity(scene.geometry), "/geometry") + _integrity(
        check_variant_integrity(scene.geometry, scene.variant), "/variant"
    )
    if issues:
        raise SceneValidationError(issues)
    return scene


def parse_scene(doc: object) -> HomeScene:
    """Migrate an untrusted document to the latest schema version, then validate it."""
    return validate_scene(doc)
