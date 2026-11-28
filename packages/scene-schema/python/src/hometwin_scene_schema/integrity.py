"""Semantic invariants JSON Schema cannot express.

Mirrors packages/scene-schema/src/integrity.ts; both run against the shared fixtures.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Literal

from .generated.models_v1 import HomeGeometry, VariantLayout, Wall

IssueCode = Literal[
    "duplicate-id",
    "unknown-wall",
    "unknown-floor",
    "unknown-room",
    "degenerate-wall",
    "opening-out-of-wall",
    "opening-taller-than-wall",
]

_EPS = 1e-6


@dataclass(frozen=True, slots=True)
class IntegrityIssue:
    path: str
    code: IssueCode
    message: str


def _wall_length(wall: Wall) -> float:
    return math.hypot(wall.end.x - wall.start.x, wall.end.z - wall.start.z)


def check_geometry_integrity(geometry: HomeGeometry) -> list[IntegrityIssue]:
    issues: list[IntegrityIssue] = []
    seen: set[str] = set()

    def claim(id_: str, path: str) -> None:
        if id_ in seen:
            issues.append(IntegrityIssue(path, "duplicate-id", f'Duplicate id "{id_}"'))
        seen.add(id_)

    for fi, floor in enumerate(geometry.floors):
        fp = f"/floors/{fi}"
        claim(floor.id, f"{fp}/id")
        walls: dict[str, Wall] = {}
        for wi, wall in enumerate(floor.walls):
            claim(wall.id, f"{fp}/walls/{wi}/id")
            walls[wall.id] = wall
            if _wall_length(wall) < _EPS:
                issues.append(
                    IntegrityIssue(
                        f"{fp}/walls/{wi}", "degenerate-wall", f'Wall "{wall.id}" has zero length'
                    )
                )
        for ri, room in enumerate(floor.rooms):
            claim(room.id, f"{fp}/rooms/{ri}/id")
        for oi, opening in enumerate(floor.openings):
            op = f"{fp}/openings/{oi}"
            claim(opening.id, f"{op}/id")
            target = walls.get(opening.wallId)
            if target is None:
                issues.append(
                    IntegrityIssue(
                        f"{op}/wallId",
                        "unknown-wall",
                        f'Opening "{opening.id}" references unknown wall "{opening.wallId}" '
                        "on this floor",
                    )
                )
                continue
            if opening.offset + opening.width > _wall_length(target) + _EPS:
                issues.append(
                    IntegrityIssue(
                        op,
                        "opening-out-of-wall",
                        f'Opening "{opening.id}" extends beyond the end of wall "{target.id}"',
                    )
                )
            if opening.sillHeight + opening.height > target.height + _EPS:
                issues.append(
                    IntegrityIssue(
                        op,
                        "opening-taller-than-wall",
                        f'Opening "{opening.id}" is taller than wall "{target.id}"',
                    )
                )
    return issues


def check_variant_integrity(geometry: HomeGeometry, variant: VariantLayout) -> list[IntegrityIssue]:
    issues: list[IntegrityIssue] = []
    floor_ids = {f.id for f in geometry.floors}
    room_ids = {r.id for f in geometry.floors for r in f.rooms}
    wall_ids = {w.id for f in geometry.floors for w in f.walls}
    seen: set[str] = set()

    for i, item in enumerate(variant.furniture):
        p = f"/furniture/{i}"
        if item.id in seen:
            issues.append(IntegrityIssue(f"{p}/id", "duplicate-id", f'Duplicate id "{item.id}"'))
        seen.add(item.id)
        if item.floorId not in floor_ids:
            issues.append(
                IntegrityIssue(
                    f"{p}/floorId",
                    "unknown-floor",
                    f'Furniture "{item.id}" references unknown floor "{item.floorId}"',
                )
            )
        if item.roomId is not None and item.roomId not in room_ids:
            issues.append(
                IntegrityIssue(
                    f"{p}/roomId",
                    "unknown-room",
                    f'Furniture "{item.id}" references unknown room "{item.roomId}"',
                )
            )
    for i, m in enumerate(variant.materials):
        is_wall = m.targetKind == "wall"
        if m.targetId not in (wall_ids if is_wall else room_ids):
            issues.append(
                IntegrityIssue(
                    f"/materials/{i}/targetId",
                    "unknown-wall" if is_wall else "unknown-room",
                    f'Material assignment references unknown {m.targetKind} "{m.targetId}"',
                )
            )
    return issues
