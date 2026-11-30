"""HomeTwin scene schema: generated models, validation, integrity checks and migrations."""

from .generated.models_v2 import (
    Floor,
    FurnitureItem,
    HomeGeometry,
    HomeScene,
    MaterialAssignment,
    Opening,
    Room,
    VariantLayout,
    Vec2,
    Vec3,
    Wall,
)
from .integrity import IntegrityIssue, check_geometry_integrity, check_variant_integrity
from .migrations import CURRENT_SCHEMA_VERSION, SchemaVersionError, migrate_to_latest
from .validate import (
    SceneValidationError,
    ValidationIssue,
    parse_scene,
    validate_geometry,
    validate_scene,
    validate_variant,
)

__all__ = [
    "CURRENT_SCHEMA_VERSION",
    "Floor",
    "FurnitureItem",
    "HomeGeometry",
    "HomeScene",
    "IntegrityIssue",
    "MaterialAssignment",
    "Opening",
    "Room",
    "SceneValidationError",
    "SchemaVersionError",
    "ValidationIssue",
    "VariantLayout",
    "Vec2",
    "Vec3",
    "Wall",
    "check_geometry_integrity",
    "check_variant_integrity",
    "migrate_to_latest",
    "parse_scene",
    "validate_geometry",
    "validate_scene",
    "validate_variant",
]
