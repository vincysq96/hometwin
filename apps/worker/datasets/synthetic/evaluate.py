"""Evaluate room-dimension estimation on the synthetic ground-truth dataset (M2 acceptance).

Two depth sources per photo:
- "oracle": exact inverse depth computed analytically from the GT room box (no furniture), which
  isolates the error of boundary detection + geometry;
- "model": Depth Anything V2 Small on the rendered image (furniture included) = real pipeline.

Three scale sources per room (what the user typed): ceiling height known, width known, nothing
(assumed 1.5 m camera height). Errors are reported only for dimensions *not* given by the user.

Usage: python evaluate.py [--out DIR] [--sources oracle,model] [--json results.json]
"""

from __future__ import annotations

import argparse
import json
import math
import statistics
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / "src"))

from hometwin_worker.reconstruction import boundaries, geometry, room  # noqa: E402

SCALES = {"height-given": ("height",), "width-given": ("width",), "no-measurement": ()}


def rotation(yaw: float, pitch: float, roll: float) -> np.ndarray:
    cy, sy = math.cos(yaw), math.sin(yaw)
    cp, sp = math.cos(pitch), math.sin(pitch)
    cr, sr = math.cos(roll), math.sin(roll)
    ry = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    rx = np.array([[1, 0, 0], [0, cp, -sp], [0, sp, cp]])
    rz = np.array([[cr, -sr, 0], [sr, cr, 0], [0, 0, 1]])
    return ry @ rx @ rz  # three.js Euler order 'YXZ'


def oracle_inverse_depth(photo: dict, width: int, height: int) -> np.ndarray:
    """Exact inverse depth (camera-space Z) of the empty room box, at the given resolution."""
    k = photo["intrinsics"]
    sx, sy = width / photo["width"], height / photo["height"]
    fx, fy, cx, cyy = k["fx"] * sx, k["fy"] * sy, k["cx"] * sx, k["cy"] * sy
    u, v = np.meshgrid(np.arange(width) + 0.5, np.arange(height) + 0.5)
    dirs = np.stack([(u - cx) / fx, -(v - cyy) / fy, -np.ones_like(u)], axis=-1)
    cam = photo["camera"]
    r = rotation(cam["yaw"], cam["pitch"], cam["roll"])
    dw = dirs @ r.T
    o = np.array(cam["position"])
    lo = np.zeros(3)
    hi = np.array([photo["room"]["w"], photo["room"]["h"], photo["room"]["d"]])
    with np.errstate(divide="ignore", invalid="ignore"):
        t = np.where(dw > 0, (hi - o) / dw, (lo - o) / dw)
    t = np.where(np.isfinite(t) & (t > 0), t, np.inf).min(axis=-1)
    return 1.0 / t  # camera-space depth equals t because dir_cam.z = -1


def model_depth(photo: dict, images: Path, model: object) -> np.ndarray:
    """Depth Anything output, cached on disk (keyed by photo id) so parameter sweeps are fast."""
    cache = images.parent / "depth-cache" / f"{photo['id']}.npy"
    if cache.exists():
        return np.load(cache)
    inv = model.inverse_depth(Image.open(images / f"{photo['id']}.jpg"))  # type: ignore[attr-defined]
    cache.parent.mkdir(exist_ok=True)
    np.save(cache, inv)
    return inv


def analyse(
    photo: dict, source: str, images: Path, model: object | None
) -> geometry.PhotoGeometry | None:
    w0, h0 = photo["width"], photo["height"]
    if source == "oracle":
        w, h = w0 // 2, h0 // 2
        inv = oracle_inverse_depth(photo, w, h)
    else:
        inv = model_depth(photo, images, model)
        h, w = inv.shape
    k0 = photo["intrinsics"]
    k = geometry.Intrinsics(
        k0["fx"] * w / w0, k0["fy"] * h / h0, k0["cx"] * w / w0, k0["cy"] * h / h0
    )
    try:
        return geometry.analyse_photo(boundaries.detect(inv), k)
    except geometry.GeometryError:
        return None


def summarise(errors: list[float]) -> dict[str, float | int]:
    if not errors:
        return {"n": 0}
    return {
        "n": len(errors),
        "mean": round(100 * statistics.mean(errors), 1),
        "median": round(100 * statistics.median(errors), 1),
        "p90": round(100 * sorted(errors)[int(0.9 * (len(errors) - 1))], 1),
    }


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--out", type=Path, default=HERE / "out")
    p.add_argument("--sources", default="oracle,model")
    p.add_argument("--json", type=Path, default=None)
    p.add_argument(
        "--split",
        choices=["all", "train", "test"],
        default="all",
        help="train = rooms 0-23, test = 24+",
    )
    p.add_argument("--prior", type=float, default=None, help="override geometry.PITCH_PRIOR_WEIGHT")
    a = p.parse_args()
    if a.prior is not None:
        geometry.PITCH_PRIOR_WEIGHT = a.prior
    specs = json.loads((a.out / "specs.json").read_text("utf8"))
    if a.split != "all":
        rooms = specs["rooms"]
        specs["rooms"] = rooms[:24] if a.split == "train" else rooms[24:]
    sources = a.sources.split(",")
    model = None
    if "model" in sources:
        from hometwin_worker.reconstruction.depth import default_model

        model = default_model()
    results: dict = {}
    for source in sources:
        t0 = time.perf_counter()
        per_photo = {
            ph["id"]: analyse(ph, source, a.out / "images", model)
            for r in specs["rooms"]
            for ph in r["photos"]
        }
        elapsed = time.perf_counter() - t0
        failures = sum(1 for g in per_photo.values() if g is None)
        res: dict = {
            "photos": len(per_photo),
            "photo_failures": failures,
            "seconds_per_photo": round(elapsed / len(per_photo), 2),
        }
        for scale, given in SCALES.items():
            errs: dict[str, list[float]] = {"width": [], "depth": [], "height": []}
            errs_by_furn: dict[str, list[float]] = {"empty": [], "furnished": []}
            for r in specs["rooms"]:
                truth = {"width": r["w"], "depth": r["d"], "height": r["h"]}
                text = room.TextSpec(**{g: truth[g] for g in given})
                proposal = room.propose(text, [per_photo[ph["id"]] for ph in r["photos"]])
                for dim in ("width", "depth", "height"):
                    if dim in given:
                        continue
                    est = getattr(proposal, dim)
                    if est.source == "default":
                        continue
                    e = room.relative_error(est.value, truth[dim])
                    errs[dim].append(e)
                    if dim != "height":
                        errs_by_furn["furnished" if r["furnished"] else "empty"].append(e)
            res[scale] = {
                **{d: summarise(v) for d, v in errs.items()},
                "horizontal_by_furniture": {k: summarise(v) for k, v in errs_by_furn.items()},
            }
        results[source] = res
    print(json.dumps(results, indent=1))
    if a.json:
        a.json.write_text(json.dumps(results, indent=1), "utf8")


if __name__ == "__main__":
    main()
