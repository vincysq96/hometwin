"""Combine per-photo estimates with the user's text into a room proposal (AI proposes, user corrects).

Capture guide (shown in the UI): stand near the middle, phone upright, wide (0.5x) lens, one photo
per wall, clockwise, starting with the wall at the top of your plan ("north"). Photos 0/2 face
north/south (their distances add up to the depth), photos 1/3 face west/east (the width).
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from statistics import median
from typing import Literal

from .geometry import PhotoGeometry

DEFAULT_CAMERA_HEIGHT = 1.5
Source = Literal["text", "photos", "photos+text-scale", "photos+assumed-scale", "default"]
DEFAULT_CEILING = 2.7


@dataclass(frozen=True, slots=True)
class TextSpec:
    """Validated output of the text parser (M1) for one room; any field may be missing."""

    width: float | None = None
    depth: float | None = None
    height: float | None = None


@dataclass(frozen=True, slots=True)
class Dimension:
    value: float
    source: Source
    confidence: float


@dataclass(frozen=True, slots=True)
class RoomProposal:
    width: Dimension
    depth: Dimension
    height: Dimension
    camera_height: float | None
    warnings: list[str] = field(default_factory=list)


def _get(photos: list[PhotoGeometry | None], i: int) -> PhotoGeometry | None:
    return photos[i] if i < len(photos) else None


def _dimension(photos: list[PhotoGeometry | None], axis: int) -> tuple[float, float] | None:
    """Robust estimate of one horizontal dimension (camera-height units) and its confidence.

    axis 0 = the axis faced by photos 0 and 2, axis 1 = photos 1 and 3. Independent estimates:
    front distances of the two opposite photos, and left+right side walls of each photo facing
    the other axis (whatever the turning direction, its side walls are an opposite pair).
    """
    estimates: list[tuple[float, float]] = []
    a, b = _get(photos, axis), _get(photos, axis + 2)
    if a and b:
        estimates.append((a.wall_distance + b.wall_distance, min(a.confidence, b.confidence)))
    for i in (1 - axis, 3 - axis):
        p = _get(photos, i)
        if p and p.left_distance and p.right_distance:
            estimates.append((p.left_distance + p.right_distance, p.confidence * 0.9))
    if not estimates:
        return None
    values = sorted(v for v, _ in estimates)
    value = median(values)
    spread = (values[-1] - values[0]) / value if len(values) > 1 else 0.3
    agreement = max(0.2, 1 - spread)
    return value, round(
        min(1.0, median(c for _, c in estimates) * agreement * (1 + 0.1 * len(estimates))), 2
    )


def propose(text: TextSpec, photos: list[PhotoGeometry | None]) -> RoomProposal:
    """Merge text and photos. Text values are authoritative; photos fill the gaps.

    Scale priority: ceiling height from text, then width, then depth; otherwise an assumed
    1.5 m camera height (flagged, low confidence).
    """
    warnings: list[str] = []
    depth_h = _dimension(photos, 0)  # in camera-height units
    width_h = _dimension(photos, 1)
    ratios = [p.ceiling_ratio for p in photos if p is not None and p.ceiling_ratio]
    ceiling_h = median(ratios) if ratios else None

    camera_h: float | None = None
    scale_source: Source = "photos+text-scale"
    if text.height and ceiling_h:
        camera_h = text.height / ceiling_h
    elif text.width and width_h:
        camera_h = text.width / width_h[0]
    elif text.depth and depth_h:
        camera_h = text.depth / depth_h[0]
    elif depth_h or width_h or ceiling_h:
        camera_h = DEFAULT_CAMERA_HEIGHT
        scale_source = "photos+assumed-scale"
        warnings.append("No measurement given: scale assumes the camera was held at 1.5 m")
    if camera_h is not None and not 0.8 <= camera_h <= 2.2:
        warnings.append(
            f"Implausible camera height {camera_h:.2f} m: check the measurement or photos"
        )

    def pick(
        text_value: float | None, est: tuple[float, float] | None, fallback: float, name: str
    ) -> Dimension:
        if text_value:
            return Dimension(round(text_value, 3), "text", 1.0)
        if est and camera_h:
            penalty = 0.6 if scale_source == "photos+assumed-scale" else 1.0
            return Dimension(round(est[0] * camera_h, 3), scale_source, round(est[1] * penalty, 2))
        warnings.append(f"{name} not measurable from the photos: default used, please check")
        return Dimension(fallback, "default", 0.1)

    height_est = (ceiling_h, 0.8) if ceiling_h else None
    return RoomProposal(
        width=pick(text.width, width_h, 4.0, "Width"),
        depth=pick(text.depth, depth_h, 4.0, "Depth"),
        height=pick(text.height, height_est, DEFAULT_CEILING, "Height"),
        camera_height=round(camera_h, 3) if camera_h else None,
        warnings=warnings,
    )


def relative_error(estimate: float, truth: float) -> float:
    return abs(estimate - truth) / truth if truth else math.inf
