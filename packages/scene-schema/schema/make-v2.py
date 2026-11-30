"""Derives scene.v2.schema.json from the frozen v1 schema (M6, ADR 0017).

Run once when the v2 design changes; the output is committed and is the source of truth for
codegen. Kept so the v1 → v2 differences are explicit and reviewable.
"""

from __future__ import annotations

import copy
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
v1 = json.loads((HERE / "scene.v1.schema.json").read_text("utf8"))
s = copy.deepcopy(v1)
d = s["$defs"]

s["$id"] = "https://hometwin.dev/schema/scene/v2"
s["title"] = "HomeScene"
s["description"] = s["description"].replace("schema version 1", "schema version 2")
s["properties"]["schemaVersion"] = {"const": 2}
d["HomeGeometry"]["properties"]["schemaVersion"] = {"const": 2}
d["VariantLayout"]["properties"]["schemaVersion"] = {"const": 2}
# Multi-floor homes: furniture height is measured from its own floor, so moving a floor up or down
# (which only touches the geometry document) keeps every variant's furniture on it (ADR 0017).
d["FurnitureItem"]["description"] = (
    "A piece of furniture placed in the home. position is the centre of the bottom face of the "
    "bounding box: x and z in world coordinates, y above the level of the item's floor; "
    "rotationY is the yaw in radians around +Y."
)


def ref(name: str) -> dict:
    return {"$ref": f"#/$defs/{name}"}


slope = {"type": "number", "minimum": -10, "maximum": 10}
angle = {"type": "number", "minimum": -7, "maximum": 7, "description": "Radians around +Y."}

d["Plane"] = {
    "title": "Plane",
    "description": "Ceiling plane: height above the floor at (x, z) is a·x + b·z + c (metres, world X/Z).",
    "type": "object",
    "additionalProperties": False,
    "required": ["a", "b", "c"],
    "properties": {"a": slope, "b": slope, "c": ref("Coordinate")},
}
d["CeilingPreset"] = {
    "title": "CeilingPreset",
    "description": "How the planes were made in the editor (for re-editing). The planes are the truth.",
    "oneOf": [
        {
            "type": "object",
            "additionalProperties": False,
            "required": ["kind", "height"],
            "properties": {"kind": {"const": "flat"}, "height": ref("Length")},
        },
        {
            "type": "object",
            "additionalProperties": False,
            "required": ["kind", "lowHeight", "highHeight", "riseAngle"],
            "properties": {
                "kind": {"const": "shed"},
                "lowHeight": ref("Length"),
                "highHeight": ref("Length"),
                "riseAngle": {
                    **angle,
                    "description": "Direction in which the ceiling rises (radians, 0 = +X).",
                },
            },
        },
        {
            "type": "object",
            "additionalProperties": False,
            "required": ["kind", "eaveHeight", "ridgeHeight", "ridgeAngle", "ridgeOffset"],
            "properties": {
                "kind": {"const": "gable"},
                "eaveHeight": ref("Length"),
                "ridgeHeight": ref("Length"),
                "ridgeAngle": {
                    **angle,
                    "description": "Direction of the ridge line (radians, 0 = along +X).",
                },
                "ridgeOffset": {
                    "type": "number",
                    "minimum": -0.5,
                    "maximum": 0.5,
                    "description": "Ridge position across the room as a fraction of its width (0 = centred).",
                },
            },
        },
        {
            "type": "object",
            "additionalProperties": False,
            "required": ["kind"],
            "properties": {"kind": {"const": "custom"}},
        },
    ],
}
d["Ceiling"] = {
    "title": "Ceiling",
    "description": "The ceiling height at a point is the lowest of the planes there (sloped attics, gables, knee walls).",
    "type": "object",
    "additionalProperties": False,
    "required": ["planes", "preset"],
    "properties": {
        "planes": {"type": "array", "items": ref("Plane"), "minItems": 1, "maxItems": 16},
        "preset": ref("CeilingPreset"),
    },
}
d["Beam"] = {
    "title": "Beam",
    "description": "Exposed beam: a straight member with a rectangular section, from start to end (world metres, Y = height above the floor).",
    "type": "object",
    "additionalProperties": False,
    "required": ["id", "start", "end", "width", "height"],
    "properties": {
        "id": ref("Id"),
        "start": ref("Vec3"),
        "end": ref("Vec3"),
        "width": {**ref("Length"), "type": "number", "maximum": 2},
        "height": {**ref("Length"), "type": "number", "maximum": 2},
        "materialId": ref("Id"),
    },
}
d["Skylight"] = {
    "title": "Skylight",
    "description": "Roof window lying on the ceiling at its centre (size measured along the ceiling).",
    "type": "object",
    "additionalProperties": False,
    "required": ["id", "center", "width", "length", "rotation"],
    "properties": {
        "id": ref("Id"),
        "center": ref("Vec2"),
        "width": {**ref("Length"), "type": "number", "maximum": 5},
        "length": {**ref("Length"), "type": "number", "maximum": 5},
        "rotation": angle,
    },
}
d["FloorVoid"] = {
    "title": "FloorVoid",
    "description": "Hole in this floor's slab (e.g. the stairwell of a stair coming from the floor below).",
    "type": "object",
    "additionalProperties": False,
    "required": ["id", "outline"],
    "properties": {
        "id": ref("Id"),
        "outline": {"type": "array", "items": ref("Vec2"), "minItems": 3, "maxItems": 64},
    },
}
d["Stair"] = {
    "title": "Stair",
    "description": "A stair on this floor rising to another floor. Steps are generated from these parameters.",
    "type": "object",
    "additionalProperties": False,
    "required": ["id", "kind", "toFloorId", "origin", "rotation", "width", "run", "steps", "turn"],
    "properties": {
        "id": ref("Id"),
        "kind": {"enum": ["straight", "l", "u", "spiral"]},
        "toFloorId": ref("Id"),
        "origin": {
            **ref("Vec2"),
            "description": "Centre of the first step's front edge (spiral: centre of the column).",
        },
        "rotation": angle,
        "width": {**ref("Length"), "type": "number", "maximum": 3},
        "run": {
            **ref("Length"),
            "type": "number",
            "maximum": 20,
            "description": "Horizontal length of the first flight (spiral: outer diameter).",
        },
        "steps": {"type": "integer", "minimum": 2, "maximum": 40},
        "turn": {"enum": ["left", "right"]},
    },
}

room = d["Room"]
room["required"] = [r for r in room["required"] if r != "ceilingHeight"] + ["ceiling"]
del room["properties"]["ceilingHeight"]
room["properties"]["ceiling"] = ref("Ceiling")
room["properties"]["beams"] = {"type": "array", "items": ref("Beam"), "maxItems": 200}
room["properties"]["skylights"] = {"type": "array", "items": ref("Skylight"), "maxItems": 50}

floor = d["Floor"]
floor["properties"]["stairs"] = {"type": "array", "items": ref("Stair"), "maxItems": 50}
floor["properties"]["voids"] = {"type": "array", "items": ref("FloorVoid"), "maxItems": 50}

(HERE / "scene.v2.schema.json").write_text(
    json.dumps(s, indent=2, ensure_ascii=False) + "\n", "utf8"
)
print("wrote scene.v2.schema.json")
