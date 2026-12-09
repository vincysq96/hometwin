"""Evaluate furniture detection and placement on the synthetic dataset (M3 acceptance).

Two pose sources:
- "oracle": exact camera pose, height and room size from the ground truth; isolates the
  detector + placement error;
- "pipeline": the real job: Depth Anything → stage-3 geometry → room proposal with the ceiling
  height typed → camera poses → placement.

A prediction matches a ground-truth piece when it is the closest unmatched one within
MATCH_RADIUS on the plan (greedy by distance). Reported: precision, recall, category accuracy on
matches (exact and by family), position error, width error. Detections are cached per photo.

Usage: python evaluate_furniture.py [--out DIR] [--split train|test|all] [--threshold 0.35]
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import statistics
import sys
import time
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / "src"))
sys.path.insert(0, str(HERE))

from evaluate import analyse  # noqa: E402

from hometwin_worker.reconstruction import furniture, room  # noqa: E402

MATCH_RADIUS = 1.0  # metres on the plan
ROTATION_TOLERANCE = math.radians(45)
# Pieces whose front matters (a round stool or table looks the same from every side).
DIRECTIONAL = {
    "sofa",
    "armchair",
    "chair",
    "bed",
    "shelf",
    "cabinet",
    "nightstand",
    "desk",
    # M10
    "kitchen",
    "appliance",
    "sanitary",
    "basin",
    "bathtub",
    "wardrobe",
    "dresser",
    "media",
    "radiator",
}
FAMILIES = {
    "sofa": "seating",
    "armchair": "seating",
    "chair": "chair",
    "stool": "chair",
    "dining-table": "table",
    "coffee-table": "table",
    "side-table": "small",
    "nightstand": "small",
    "shelf": "storage",
    "cabinet": "storage",
    "desk": "table",
    "bed": "bed",
    # M10
    "kitchen": "kitchen",
    "appliance": "kitchen",
    "sanitary": "bath",
    "basin": "bath",
    "shower": "bath",
    "bathtub": "bath",
    "wardrobe": "storage",
    "dresser": "storage",
    "entryway": "storage",
    "media": "storage",
    "rug": "rug",
    "lamp": "decor",
    "plant": "decor",
    "radiator": "radiator",
}


def detections(photo: dict, images: Path, detector: furniture.Detector | None) -> list[dict]:
    key = hashlib.sha256(json.dumps([c.phrase for c in furniture.PROMPT]).encode()).hexdigest()[:10]
    cache = images.parent / "det-cache" / key / f"{photo['id']}.json"
    if cache.exists():
        return json.loads(cache.read_text("utf8"))
    if detector is None:
        raise LookupError(photo["id"])
    dets = [
        {"category": d.category, "score": d.score, "box": list(d.box)}
        for d in detector.detect(Image.open(images / f"{photo['id']}.jpg"))
    ]
    cache.parent.mkdir(parents=True, exist_ok=True)
    cache.write_text(json.dumps(dets), "utf8")
    return dets


def oracle_poses(r: dict) -> list[furniture.CameraPose]:
    out = []
    for ph in r["photos"]:
        cam = ph["camera"]
        out.append(
            furniture.CameraPose(
                x=cam["position"][0],
                z=cam["position"][2],
                bearing_deg=(-math.degrees(cam["yaw"])) % 360,  # three.js yaw turns left
                pitch_deg=math.degrees(cam["pitch"]),
                height=cam["position"][1],
            )
        )
    return out


def match(
    pred: list[furniture.FurnitureProposal], truth: list[dict]
) -> list[tuple[int, int, float]]:
    pairs = sorted(
        (math.hypot(p.x - t["position"][0], p.z - t["position"][2]), i, j)
        for i, p in enumerate(pred)
        for j, t in enumerate(truth)
    )
    used_p, used_t, out = set(), set(), []
    for d, i, j in pairs:
        if d > MATCH_RADIUS:
            break
        if i in used_p or j in used_t:
            continue
        used_p.add(i)
        used_t.add(j)
        out.append((i, j, d))
    return out


def rank_assets(assets: dict[str, dict], p: furniture.FurnitureProposal) -> list[str]:
    """Same ordering as the web's rankAssets (packages/editor-core/src/furniture-proposals.ts):
    closest width, then height (log ratios, height weighted half)."""

    def cost(a: dict) -> float:
        d = a["dimensions"]
        return abs(math.log(d["x"] / p.width)) + 0.5 * abs(math.log(d["y"] / p.height))

    same = [a for a in assets.values() if a["category"] == p.category]
    return [a["id"] for a in sorted(same, key=lambda a: (cost(a), a["id"]))]


def _angle_diff(a: float, b: float) -> float:
    return abs((a - b + math.pi) % (2 * math.pi) - math.pi)


def _mean_median(values: list[float]) -> dict[str, float | None]:
    if not values:
        return {"mean": None, "median": None}
    return {
        "mean": round(statistics.mean(values), 3),
        "median": round(statistics.median(values), 3),
    }


@dataclass
class Tally:
    """Accumulates matches over rooms for one pose source."""

    assets: dict[str, dict]
    tp: int = 0
    fp: int = 0
    fn: int = 0
    cat_ok: int = 0
    fam_ok: int = 0
    pos_err: list[float] = field(default_factory=list)
    width_err: list[float] = field(default_factory=list)
    rot_ok: int = 0
    rot_n: int = 0
    top1: int = 0
    top3: int = 0
    retrieval_n: int = 0
    per_cat: dict[str, Counter] = field(default_factory=lambda: defaultdict(Counter))
    confusion: Counter = field(default_factory=Counter)

    def add(self, pred: list[furniture.FurnitureProposal], truth: list[dict]) -> None:
        m = match(pred, truth)
        self.tp += len(m)
        self.fp += len(pred) - len(m)
        self.fn += len(truth) - len(m)
        matched_t = {j for _, j, _ in m}
        for j, t in enumerate(truth):
            self.per_cat[t["category"]]["n"] += 1
            self.per_cat[t["category"]]["found"] += j in matched_t
        for i, j, dist in m:
            pc, tc = pred[i].category, truth[j]["category"]
            self.cat_ok += pc == tc
            self.fam_ok += FAMILIES[pc] == FAMILIES[tc]
            if pc != tc:
                self.confusion[f"{tc}->{pc}"] += 1
            self.pos_err.append(dist)
            true_w = self.assets[truth[j]["assetId"]]["dimensions"]["x"]
            self.width_err.append(abs(pred[i].width - true_w) / true_w)
            if tc in DIRECTIONAL:
                self.rot_n += 1
                self.rot_ok += (
                    _angle_diff(pred[i].rotation_y, truth[j]["rotationY"]) <= ROTATION_TOLERANCE
                )
            if pc == tc:  # retrieval is only defined when the category is right
                ranked = rank_assets(self.assets, pred[i])
                self.retrieval_n += 1
                self.top1 += ranked[:1] == [truth[j]["assetId"]]
                self.top3 += truth[j]["assetId"] in ranked[:3]

    def summary(self, rooms: int) -> dict:
        n = max(1, self.tp)
        return {
            "rooms": rooms,
            "truth": self.tp + self.fn,
            "predicted": self.tp + self.fp,
            "precision": round(self.tp / max(1, self.tp + self.fp), 3),
            "recall": round(self.tp / max(1, self.tp + self.fn), 3),
            "category_accuracy": round(self.cat_ok / n, 3),
            "family_accuracy": round(self.fam_ok / n, 3),
            "position_error_m": _mean_median(self.pos_err),
            "width_error_rel": _mean_median(self.width_err),
            "rotation_within_45deg": round(self.rot_ok / max(1, self.rot_n), 3),
            "rotation_n": self.rot_n,
            "retrieval_top1": round(self.top1 / max(1, self.retrieval_n), 3),
            "retrieval_top3": round(self.top3 / max(1, self.retrieval_n), 3),
            "retrieval_n": self.retrieval_n,
            "recall_by_category": {
                c: f"{v['found']}/{v['n']}" for c, v in sorted(self.per_cat.items())
            },
            "top_confusions": self.confusion.most_common(6),
        }


def load_detections(rooms: list[dict], images: Path) -> dict[str, list[dict]]:
    detector: furniture.Detector | None = None
    dets: dict[str, list[dict]] = {}
    for r in rooms:
        for ph in r["photos"]:
            try:
                dets[ph["id"]] = detections(ph, images, detector)
            except LookupError:  # cache miss: load the model once, detect at a low threshold
                detector = furniture.default_detector()
                detector.threshold = 0.2
                dets[ph["id"]] = detections(ph, images, detector)
    return dets


def pipeline_poses(
    r: dict, images: Path, depth_model: object
) -> tuple[list[furniture.CameraPose | None], tuple[float, float]]:
    """The real job: depth → geometry → room proposal (ceiling height typed) → poses."""
    per_photo = [analyse(ph, "model", images, depth_model) for ph in r["photos"]]
    prop = room.propose(room.TextSpec(height=r["h"]), per_photo)
    dims = (prop.width.value, prop.depth.value)
    if prop.camera_height is None:
        return [None] * len(r["photos"]), dims
    return furniture.camera_poses(per_photo, dims[0], dims[1], prop.camera_height), dims


def predict(
    r: dict,
    poses: list[furniture.CameraPose | None],
    dims: tuple[float, float],
    dets: dict[str, list[dict]],
    f35: float,
    threshold: float,
) -> list[furniture.FurnitureProposal]:
    placed = []
    for j, ph in enumerate(r["photos"]):
        pose = poses[j]
        if pose is None:
            continue
        for d in dets[ph["id"]]:
            if d["score"] < threshold:
                continue
            det = furniture.Detection(d["category"], d["score"], tuple(d["box"]))
            if not furniture.proposed([det]):
                continue
            p = furniture.place(det, pose, (ph["width"], ph["height"]), f35, dims, j)
            if p is not None:
                placed.append(p)
    return furniture.split_runs(furniture.merge(placed))


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--out", type=Path, default=HERE / "out-furniture")
    p.add_argument("--split", choices=["all", "train", "test"], default="all")
    p.add_argument("--sources", default="oracle,pipeline")
    p.add_argument("--threshold", type=float, default=furniture.SCORE_THRESHOLD)
    p.add_argument("--json", type=Path, default=None)
    a = p.parse_args()
    specs = json.loads((a.out / "specs.json").read_text("utf8"))
    rooms = specs["rooms"]
    if a.split != "all":
        half = len(rooms) // 2  # first half train, second half held-out (24/24 on M3)
        rooms = rooms[:half] if a.split == "train" else rooms[half:]
    images = a.out / "images"
    catalog = HERE.parents[3] / "apps/web/public/catalog/catalog.json"
    assets = {x["id"]: x for x in json.loads(catalog.read_text("utf8"))["assets"]}
    t0 = time.perf_counter()
    dets = load_detections(rooms, images)
    results: dict = {
        "detection_seconds_per_photo_incl_cache": round(
            (time.perf_counter() - t0) / max(1, len(dets)), 2
        )
    }
    depth_model = None
    for source in a.sources.split(","):
        tally = Tally(assets)
        for r in rooms:
            if source == "oracle":
                poses: list[furniture.CameraPose | None] = list(oracle_poses(r))
                dims = (r["w"], r["d"])
            else:
                if depth_model is None:
                    from hometwin_worker.reconstruction.depth import default_model

                    depth_model = default_model()
                poses, dims = pipeline_poses(r, images, depth_model)
            tally.add(predict(r, poses, dims, dets, specs["f35"], a.threshold), r["furniture"])
        results[source] = tally.summary(len(rooms))
    print(json.dumps(results, indent=1))
    if a.json:
        a.json.write_text(json.dumps(results, indent=1), "utf8")


if __name__ == "__main__":
    main()
