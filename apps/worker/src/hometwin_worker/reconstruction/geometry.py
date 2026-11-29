"""Single-view room geometry from floor/ceiling boundaries (Manhattan, upright camera).

Everything is expressed in units of the camera height h (scale-free); the metric scale comes
later from one user measurement. Frame: X right, Y up, Z forward, camera at the origin.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np
from numpy.typing import NDArray

from .boundaries import Boundaries

FloatArray = NDArray[np.float64]
DIAG_35MM = 43.27


@dataclass(frozen=True, slots=True)
class Intrinsics:
    fx: float
    fy: float
    cx: float
    cy: float

    @classmethod
    def from_f35(cls, width: int, height: int, f35: float) -> Intrinsics:
        """Pinhole intrinsics from the 35 mm-equivalent focal length (defined on the diagonal)."""
        f = f35 * math.hypot(width, height) / DIAG_35MM
        return cls(f, f, width / 2, height / 2)


@dataclass(frozen=True, slots=True)
class PhotoGeometry:
    """Per-photo estimate. Distances are in units of camera height."""

    wall_distance: float  # perpendicular distance to the facing wall
    left_distance: float | None  # distance to the side wall on the left, if visible
    right_distance: float | None
    ceiling_ratio: float | None  # ceiling height / camera height
    pitch_deg: float
    wall_angle_deg: float  # facing wall direction relative to the image X axis
    inlier_fraction: float
    columns_used: int
    confidence: float


class GeometryError(ValueError):
    """Not enough evidence in the photo (e.g. floor not visible)."""


def _rays(u: FloatArray, v: FloatArray, k: Intrinsics, pitch: float) -> FloatArray:
    """Unit-free rays in the level frame for pixels (u, v) of a camera pitched up by `pitch`."""
    x = (u - k.cx) / k.fx
    y = (k.cy - v) / k.fy
    z = np.ones_like(x)
    c, s = math.cos(pitch), math.sin(pitch)
    return np.stack([x, y * c + z * s, -y * s + z * c], axis=-1)


def level_ray(u: float, v: float, k: Intrinsics, pitch: float) -> tuple[float, float, float]:
    """Ray (X right, Y up, Z forward) of one pixel in the level frame (scalar form of _rays)."""
    r = _rays(np.array([u], dtype=np.float64), np.array([v], dtype=np.float64), k, pitch)[0]
    return float(r[0]), float(r[1]), float(r[2])


def floor_points(u: FloatArray, v: FloatArray, k: Intrinsics, pitch: float) -> FloatArray:
    """Intersect floor-boundary rays with the floor plane y = -1 → (X, Z) points."""
    r = _rays(u, v, k, pitch)
    t = -1.0 / r[:, 1]
    pts = np.stack([r[:, 0] * t, r[:, 2] * t], axis=-1)
    valid = (r[:, 1] < -1e-6) & (t > 0) & (t < 1e3)
    return pts[valid]


def _horizontal_range(r: FloatArray) -> FloatArray:
    return np.hypot(r[:, 0], r[:, 2])


def ceiling_ratios(
    u: FloatArray, vf: FloatArray, vc: FloatArray, k: Intrinsics, pitch: float
) -> FloatArray:
    """Per column: (H - h)/h assuming floor and ceiling boundaries lie on the same wall line."""
    rf, rc = _rays(u, vf, k, pitch), _rays(u, vc, k, pitch)
    with np.errstate(divide="ignore", invalid="ignore"):
        range_f = _horizontal_range(rf) / -rf[:, 1]  # horizontal distance per unit camera height
        range_c = _horizontal_range(rc) / rc[:, 1]  # horizontal distance per unit (H - h)
        r = range_f / range_c
    ok = (rf[:, 1] < 0) & (rc[:, 1] > 0) & np.isfinite(r) & (r > 0.05) & (r < 10)
    return r[ok]


MAX_PITCH_DEG = 8.0  # the capture guide asks to hold the phone level
PITCH_PRIOR_DEG = 4.0
# Weight of the level-camera prior against the data term (tuned on the training split of the
# synthetic dataset, see datasets/synthetic/evaluate.py --tune).
PITCH_PRIOR_WEIGHT = 5e-4
MIN_DISTANCE, MAX_DISTANCE = 0.25, 8.0  # facing-wall distance, in camera heights
MAX_WALL_ANGLE_DEG = 35.0  # the facing wall must be roughly frontal


def _robust_log_var(r: FloatArray) -> float:
    """Variance of log ratios after trimming outliers (median ± 2.5 MAD)."""
    lr = np.log(r)
    med = np.median(lr)
    mad = np.median(np.abs(lr - med)) or 1e-6
    kept = lr[np.abs(lr - med) < 2.5 * 1.4826 * mad]
    return float(np.var(kept)) if kept.size >= 4 else math.inf


def estimate_pitch(u: FloatArray, vf: FloatArray, vc: FloatArray, k: Intrinsics) -> float:
    """Pitch that makes the ceiling/camera height ratio constant across columns (MAP with a
    Gaussian prior around level, bounded to the range the capture guide allows)."""
    best, best_cost = 0.0, math.inf
    for deg in np.arange(-MAX_PITCH_DEG, MAX_PITCH_DEG + 0.01, 0.25):
        r = ceiling_ratios(u, vf, vc, k, math.radians(deg))
        if r.size < max(6, u.size // 2):
            continue
        # The prior only breaks near-ties: the data term dominates when it is informative.
        cost = _robust_log_var(r) + PITCH_PRIOR_WEIGHT * (deg / PITCH_PRIOR_DEG) ** 2
        if cost < best_cost:
            best, best_cost = math.radians(deg), cost
    return best


def fit_wall(
    points: FloatArray, iterations: int = 400, tolerance: float = 0.03, seed: int = 0
) -> tuple[float, float, float]:
    """RANSAC line on floor points → (perpendicular distance from origin, angle, inlier fraction).

    Only roughly frontal lines (normal within MAX_WALL_ANGLE_DEG of the optical axis) at plausible
    distances are candidates: the facing wall, not a side wall at the edge of a wide-angle frame.
    Tolerance is relative to the distance (3 %), so it scales with the room.
    """
    if len(points) < 4:
        raise GeometryError("Floor boundary not visible enough")
    rng = np.random.default_rng(seed)
    best: tuple[float, float, float] | None = None
    best_score = -1
    for _ in range(iterations):
        i, j = rng.choice(len(points), 2, replace=False)
        p, q = points[i], points[j]
        d = q - p
        norm = float(np.hypot(*d))
        if norm < 1e-6:
            continue
        n = np.array([-d[1], d[0]]) / norm
        dist = float(abs(n @ p))
        if not MIN_DISTANCE <= dist <= MAX_DISTANCE:
            continue
        if math.degrees(math.acos(min(1.0, abs(float(n[1]))))) > MAX_WALL_ANGLE_DEG:
            continue
        resid = np.abs(points @ n - (n @ p))
        inliers = resid < tolerance * dist
        score = int(inliers.sum())
        if score > best_score:
            best_score = score
            # Refine with total least squares on the inliers.
            pts = points[inliers]
            centre = pts.mean(axis=0)
            _, _, vt = np.linalg.svd(pts - centre)
            normal = vt[-1]
            if normal[1] < 0:  # orient the normal forwards so angles stay in (-90°, 90°]
                normal = -normal
            refined = float(abs(normal @ centre))
            if MIN_DISTANCE <= refined <= MAX_DISTANCE:
                best = (
                    refined,
                    math.degrees(math.atan2(normal[0], normal[1])),
                    score / len(points),
                )
    if best is None:
        raise GeometryError("No wall line found")
    return best


def side_walls(
    points: FloatArray, front_distance: float, front_angle_deg: float
) -> tuple[float | None, float | None]:
    """Distances to the walls perpendicular to the facing wall (Manhattan), if enough floor
    boundary points lie on them. Points are rotated so that the facing wall is horizontal."""
    a = math.radians(front_angle_deg)
    rot = np.array([[math.cos(a), -math.sin(a)], [math.sin(a), math.cos(a)]])
    p = points @ rot.T
    near = p[:, 1] < front_distance * 0.97  # in front of the facing wall
    out: list[float | None] = []
    for side in (-1, 1):
        x = p[near & (side * p[:, 0] > 0.2), 0] * side
        if x.size < 4:
            out.append(None)
            continue
        # 1D RANSAC: the largest cluster of |X| values within 4 % of each other.
        best, best_n = None, 0
        for c in x:
            members = x[np.abs(x - c) < 0.04 * c]
            if members.size > best_n:
                best, best_n = float(np.median(members)), members.size
        ok = best is not None and best_n >= 4 and MIN_DISTANCE <= best <= MAX_DISTANCE
        out.append(best if ok else None)
    return out[0], out[1]


def analyse_photo(b: Boundaries, k: Intrinsics) -> PhotoGeometry:
    # Drop columns that fit clearly worse than the rest (furniture, clutter, depth artefacts);
    # the absolute floor keeps clean columns when every residual is tiny.
    good = b.residual <= max(1.5 * float(np.quantile(b.residual, 0.75)), 0.02)
    has_floor = ~np.isnan(b.floor_rows) & good
    if has_floor.sum() < 6:
        raise GeometryError(
            "The floor is not visible: hold the phone upright and use the wide lens"
        )
    both = has_floor & ~np.isnan(b.ceiling_rows) & good
    u, vf, vc = b.columns, b.floor_rows, b.ceiling_rows
    pitch = estimate_pitch(u[both], vf[both], vc[both], k) if both.sum() >= 6 else 0.0
    pts = floor_points(u[has_floor], vf[has_floor], k, pitch)
    distance, angle, inliers = fit_wall(pts)
    left, right = side_walls(pts, distance, angle)
    ratios = (
        ceiling_ratios(u[both], vf[both], vc[both], k, pitch) if both.sum() >= 6 else np.array([])
    )
    ceiling = float(1 + np.median(ratios)) if ratios.size >= 3 else None
    coverage = has_floor.mean()
    confidence = float(np.clip(inliers * coverage * (1.0 if ceiling else 0.8), 0, 1))
    return PhotoGeometry(
        wall_distance=distance,
        left_distance=left,
        right_distance=right,
        ceiling_ratio=ceiling,
        pitch_deg=math.degrees(pitch),
        wall_angle_deg=angle,
        inlier_fraction=inliers,
        columns_used=int(has_floor.sum()),
        confidence=confidence,
    )
