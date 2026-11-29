"""Floor/wall/ceiling boundaries from a relative inverse-depth map.

For an upright camera, along one image column the inverse depth D(v) is:
- linear and *decreasing upwards* on the ceiling (points get farther towards the horizon),
- constant on a vertical wall (every point of a vertical line has the same depth),
- linear and *increasing downwards* on the floor.
That structure is invariant to the unknown scale and shift of affine-invariant depth models
(Depth Anything), so we fit a 3-piece model per column and read the two breakpoints.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from numpy.typing import NDArray

FloatArray = NDArray[np.float64]


@dataclass(frozen=True, slots=True)
class Boundaries:
    """Per sampled column: x pixel, floor row and ceiling row (NaN when not visible), fit error."""

    columns: FloatArray
    floor_rows: FloatArray
    ceiling_rows: FloatArray
    residual: FloatArray


def _prefix(v: FloatArray, y: FloatArray) -> dict[str, FloatArray]:
    def cs(a: FloatArray) -> FloatArray:
        return np.concatenate([[0.0], np.cumsum(a)])

    return {
        "n": cs(np.ones_like(v)),
        "x": cs(v),
        "xx": cs(v * v),
        "y": cs(y),
        "yy": cs(y * y),
        "xy": cs(v * y),
    }


def _seg(
    p: dict[str, FloatArray], i: NDArray[np.int64], j: NDArray[np.int64], linear: bool
) -> FloatArray:
    """Least-squares SSE of y on [i, j) (constant or linear in x), vectorised over (i, j)."""
    n = p["n"][j] - p["n"][i]
    sy = p["y"][j] - p["y"][i]
    syy = p["yy"][j] - p["yy"][i]
    with np.errstate(divide="ignore", invalid="ignore"):
        const = syy - np.where(n > 0, sy * sy / n, 0.0)
        if not linear:
            return np.maximum(const, 0.0)
        sx = p["x"][j] - p["x"][i]
        sxx = p["xx"][j] - p["xx"][i]
        sxy = p["xy"][j] - p["xy"][i]
        vx = sxx - np.where(n > 0, sx * sx / n, 0.0)
        cov = sxy - np.where(n > 0, sx * sy / n, 0.0)
        lin = const - np.where(vx > 1e-12, cov * cov / vx, 0.0)
    return np.maximum(lin, 0.0)


def _slope(p: dict[str, FloatArray], i: int, j: int) -> float:
    n = p["n"][j] - p["n"][i]
    if n < 2:
        return 0.0
    sx, sy = p["x"][j] - p["x"][i], p["y"][j] - p["y"][i]
    vx = p["xx"][j] - p["xx"][i] - sx * sx / n
    cov = p["xy"][j] - p["xy"][i] - sx * sy / n
    return float(cov / vx) if vx > 1e-12 else 0.0


def fit_column(d: FloatArray, min_seg: int = 4) -> tuple[float, float, float]:
    """Best (ceiling_end, floor_start, normalised SSE) for one column of inverse depth.

    Rows [0, a) ceiling (may be empty), [a, b) wall, [b, n) floor (may be empty). Returns NaN for a
    boundary whose segment is empty or whose slope has the wrong sign.
    """
    n = d.size
    v = np.arange(n, dtype=np.float64)
    p = _prefix(v, d)
    a = np.arange(0, n - min_seg + 1)
    b = np.arange(min_seg, n + 1)
    aa, bb = np.meshgrid(a, b, indexing="ij")
    ok = (bb - aa >= min_seg) & ((aa == 0) | (aa >= min_seg)) & ((bb == n) | (n - bb >= min_seg))
    sse = (
        _seg(p, np.zeros_like(aa), aa, linear=True)
        + _seg(p, aa, bb, linear=False)
        + _seg(p, bb, np.full_like(bb, n), linear=True)
    )
    sse = np.where(ok, sse, np.inf)
    k = int(np.argmin(sse))
    ia, ib = int(aa.flat[k]), int(bb.flat[k])
    scale = float(np.var(d) * n) or 1.0
    ceiling = float(ia) if ia > 0 and _slope(p, 0, ia) < 0 else float("nan")
    floor = float(ib) if ib < n and _slope(p, ib, n) > 0 else float("nan")
    return ceiling, floor, float(sse.flat[k]) / scale


def detect(inverse_depth: FloatArray, columns: int = 64, rows: int = 160) -> Boundaries:
    """Fit every sampled column. Rows are subsampled for speed and mapped back to pixels."""
    h, w = inverse_depth.shape
    row_idx = np.linspace(0, h - 1, min(rows, h)).round().astype(int)
    col_idx = np.linspace(0, w - 1, min(columns, w) + 2)[1:-1].round().astype(int)
    d = inverse_depth.astype(np.float64)
    d = (d - d.min()) / (np.ptp(d) or 1.0)
    floors, ceilings, res = [], [], []
    for c in col_idx:
        col = d[row_idx, c]
        ce, fl, r = fit_column(col)
        to_px = (h - 1) / (len(row_idx) - 1)
        ceilings.append(ce * to_px if not np.isnan(ce) else np.nan)
        floors.append(fl * to_px if not np.isnan(fl) else np.nan)
        res.append(r)
    return Boundaries(
        columns=col_idx.astype(np.float64),
        floor_rows=np.array(floors),
        ceiling_rows=np.array(ceilings),
        residual=np.array(res),
    )
