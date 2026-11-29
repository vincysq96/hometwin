"""Stage 4: furniture detection (Grounding DINO tiny, Apache-2.0) and placement on the plan.

Detection is open-vocabulary: the prompt is the list of catalogue categories, so the detector
only ever proposes things the catalogue can furnish. Placement reuses the stage-3 camera model:
the bottom edge of a box touches the floor, so its back-projection on the floor plane gives the
position; the box width at that distance gives the size. Everything here except `Detector` is
pure and unit-tested; the detector is covered by an integration test with the real model.

Room frame (as the editor, ADR 0003): origin at the north-west corner, x east, z south, metres.
Compass bearings are clockwise from north. rotationY follows the scene schema: 0 means the
piece's front faces south (+z), positive angles turn counter-clockwise seen from above.
"""

from __future__ import annotations

import math
import os
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from numpy.typing import NDArray
from PIL import Image

from .geometry import Intrinsics, PhotoGeometry, level_ray

FloatArray = NDArray[np.float64]

INPUT_SIZE = 800  # the ONNX export has a fixed 800x800 input (preprocessor_config.json)
MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)


@dataclass(frozen=True, slots=True)
class Category:
    id: str  # catalogue category
    phrase: str  # text prompt for the detector
    size: tuple[float, float, float]  # typical width, depth, height in metres (catalogue-like)
    against_wall: bool  # usually placed with its back to a wall


# Typical sizes are rounded medians of common furniture (and of the CC0 catalogue). The score
# threshold was chosen on the training split (rooms f00-f23) only.
CATEGORIES: tuple[Category, ...] = (
    Category("sofa", "sofa", (2.0, 0.85, 0.85), True),
    Category("armchair", "armchair", (0.85, 0.9, 1.0), True),
    Category("chair", "chair", (0.45, 0.55, 0.95), False),
    Category("dining-table", "dining table", (1.8, 1.0, 0.8), False),
    Category("coffee-table", "coffee table", (1.1, 0.7, 0.45), False),
    Category("shelf", "bookshelf", (1.1, 0.45, 1.9), True),
    Category("bed", "bed", (1.4, 2.0, 1.1), True),
    Category("nightstand", "nightstand", (0.5, 0.45, 0.65), True),
    Category("stool", "stool", (0.45, 0.45, 0.5), False),
    Category("side-table", "side table", (0.55, 0.45, 0.55), False),
    Category("desk", "desk", (1.4, 0.7, 0.78), True),
    Category("cabinet", "cabinet", (1.6, 0.5, 0.8), True),
)
BY_ID = {c.id: c for c in CATEGORIES}
# The detector confuses look-alike categories (an armchair is "a small sofa"). For each detector
# label, the categories it may really be; the measured size decides among them.
LOOKALIKES: dict[str, tuple[str, ...]] = {
    "sofa": ("sofa", "armchair"),
    "armchair": ("armchair", "sofa"),
    "chair": ("chair", "stool"),
    "stool": ("stool", "chair", "side-table"),
    "dining-table": ("dining-table", "coffee-table", "side-table", "nightstand", "stool"),
    "coffee-table": ("coffee-table", "dining-table", "side-table", "stool"),
    "side-table": ("side-table", "nightstand", "stool", "coffee-table"),
    "desk": ("desk", "dining-table"),
    "shelf": ("shelf", "cabinet", "nightstand"),
    "cabinet": ("cabinet", "shelf", "nightstand"),
    "nightstand": ("nightstand", "cabinet", "side-table"),
    "bed": ("bed",),
}
SCORE_THRESHOLD = 0.25
NMS_IOU = 0.6
MAX_BOX_WIDTH = 0.9  # wider boxes are floor or wall surfaces, not furniture
WALL_SNAP = 0.45  # metres between a piece's back and a wall to treat it as against that wall


# --- Prompt encoding (BERT uncased WordPiece; prompts are fixed lowercase ASCII phrases) ------


def load_vocab(path: Path) -> dict[str, int]:
    with path.open(encoding="utf8") as f:
        return {line.rstrip("\n"): i for i, line in enumerate(f)}


def wordpiece(word: str, vocab: dict[str, int]) -> list[int]:
    """Greedy longest-match-first WordPiece, as BertTokenizer does for a single word."""
    out: list[int] = []
    start = 0
    while start < len(word):
        end, piece_id = len(word), None
        while start < end:
            piece = word[start:end] if start == 0 else "##" + word[start:end]
            if piece in vocab:
                piece_id = vocab[piece]
                break
            end -= 1
        if piece_id is None:
            return [vocab["[UNK]"]]
        out.append(piece_id)
        start = end
    return out


def encode_prompt(
    phrases: list[str], vocab: dict[str, int]
) -> tuple[NDArray[np.int64], list[tuple[int, int]]]:
    """'[CLS] sofa . dining table . [SEP]' → token ids and each phrase's token span."""
    ids = [vocab["[CLS]"]]
    spans: list[tuple[int, int]] = []
    for phrase in phrases:
        start = len(ids)
        for word in phrase.lower().split():
            ids += wordpiece(word, vocab)
        spans.append((start, len(ids)))
        ids.append(vocab["."])
    ids.append(vocab["[SEP]"])
    return np.array([ids], dtype=np.int64), spans


# --- Detection -----------------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class Detection:
    category: str
    score: float
    box: tuple[float, float, float, float]  # x0, y0, x1, y1 normalised to [0, 1]


def _iou(a: tuple[float, float, float, float], b: tuple[float, float, float, float]) -> float:
    ix = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return inter / union if union > 0 else 0.0


def postprocess(
    logits: FloatArray,
    boxes: FloatArray,
    spans: list[tuple[int, int]],
    categories: tuple[Category, ...] = CATEGORIES,
    threshold: float = SCORE_THRESHOLD,
) -> list[Detection]:
    """Per query: best phrase (max token probability inside the phrase span), threshold,
    drop surface-sized boxes, then class-agnostic NMS (the detector often labels one object
    with two phrases, e.g. sofa and chair)."""
    probs = 1.0 / (1.0 + np.exp(-np.asarray(logits, dtype=np.float64)))
    per_phrase = np.stack([probs[:, a:b].max(axis=1) for a, b in spans], axis=1)
    best = per_phrase.max(axis=1)
    label = per_phrase.argmax(axis=1)
    candidates: list[Detection] = []
    for q in np.argsort(-best):
        score = float(best[q])
        if score < threshold:
            break
        cx, cy, w, h = (float(v) for v in boxes[q])
        box = (
            max(0.0, cx - w / 2),
            max(0.0, cy - h / 2),
            min(1.0, cx + w / 2),
            min(1.0, cy + h / 2),
        )
        if box[2] - box[0] >= MAX_BOX_WIDTH or box[2] <= box[0] or box[3] <= box[1]:
            continue
        if any(_iou(box, d.box) > NMS_IOU for d in candidates):
            continue
        candidates.append(Detection(categories[int(label[q])].id, round(score, 3), box))
    return candidates


def preprocess(img: Image.Image) -> NDArray[np.float32]:
    arr = (
        np.asarray(
            img.convert("RGB").resize((INPUT_SIZE, INPUT_SIZE), Image.Resampling.BILINEAR),
            dtype=np.float32,
        )
        / 255.0
    )
    arr = (arr - MEAN) / STD
    return arr.transpose(2, 0, 1)[None].astype(np.float32)


class Detector:
    """Grounding DINO tiny (int8 ONNX) on CPU; one forward pass per photo, all categories."""

    def __init__(
        self, model_path: Path, vocab_path: Path, threshold: float = SCORE_THRESHOLD
    ) -> None:
        import onnxruntime as ort

        self.threshold = threshold

        opts = ort.SessionOptions()
        opts.intra_op_num_threads = int(os.environ.get("HOMETWIN_ORT_THREADS", os.cpu_count() or 4))
        self._session = ort.InferenceSession(
            str(model_path), opts, providers=["CPUExecutionProvider"]
        )
        self._ids, self._spans = encode_prompt(
            [c.phrase for c in CATEGORIES], load_vocab(vocab_path)
        )

    def detect(self, img: Image.Image) -> list[Detection]:
        n = self._ids.shape[1]
        logits, boxes = self._session.run(
            None,
            {
                "pixel_values": preprocess(img),
                "input_ids": self._ids,
                "token_type_ids": np.zeros((1, n), dtype=np.int64),
                "attention_mask": np.ones((1, n), dtype=np.int64),
                "pixel_mask": np.ones((1, INPUT_SIZE, INPUT_SIZE), dtype=np.int64),
            },
        )
        return postprocess(logits[0], boxes[0], self._spans, threshold=self.threshold)


def default_detector() -> Detector:
    from .depth import ensure_model

    return Detector(
        ensure_model("grounding-dino-tiny-int8"), ensure_model("grounding-dino-tiny-vocab")
    )


# --- Camera poses from the stage-3 geometry --------------------------------------------------


@dataclass(frozen=True, slots=True)
class CameraPose:
    x: float  # metres from the west wall
    z: float  # metres from the north wall
    bearing_deg: float  # where the camera looks, clockwise from north
    pitch_deg: float
    height: float  # metres above the floor


def _axis_position(near: float | None, far: float | None, length: float, camera_h: float) -> float:
    """Camera coordinate along one axis from the distances (camera-height units) to the two walls
    on that axis; the ratio form stays consistent with the room size the user confirms."""
    if near and far:
        return length * near / (near + far)
    if near:
        return min(length, near * camera_h)
    if far:
        return max(0.0, length - far * camera_h)
    return length / 2


def camera_poses(
    photos: list[PhotoGeometry | None], width: float, depth: float, camera_h: float
) -> list[CameraPose | None]:
    """Capture guide (since M3): photo 0 faces the north wall, then turn right (clockwise):
    photo 1 east, photo 2 south, photo 3 west. The facing wall's angle in each photo gives the
    camera's exact bearing (the wall normal appears rotated by minus the camera yaw)."""

    def dist(i: int) -> float | None:
        p = photos[i] if i < len(photos) else None
        return p.wall_distance if p else None

    x = _axis_position(dist(3), dist(1), width, camera_h)
    z = _axis_position(dist(0), dist(2), depth, camera_h)
    poses: list[CameraPose | None] = []
    for j, p in enumerate(photos):
        if p is None:
            poses.append(None)
            continue
        poses.append(CameraPose(x, z, (90.0 * j - p.wall_angle_deg) % 360, p.pitch_deg, camera_h))
    return poses


# --- Placement -----------------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class FurnitureProposal:
    category: str
    x: float
    z: float
    rotation_y: float
    width: float  # measured from the box (metres)
    depth: float  # typical for the category (not observable in one view)
    height: float  # measured from the box
    confidence: float
    photo_index: int
    box: tuple[float, float, float, float]


def _floor_hit(
    u: float, v: float, k: Intrinsics, pitch: float, camera_h: float
) -> tuple[float, float] | None:
    """Pixel → (X right, Z forward) on the floor in metres, camera level frame; None above the
    horizon or implausibly far."""
    r = level_ray(u, v, k, pitch)
    if r[1] >= -1e-3:
        return None
    t = camera_h / -r[1]
    x, z = r[0] * t, r[2] * t
    if z <= 0 or math.hypot(x, z) > 15:
        return None
    return x, z


def refine_category(label: str, width: float, height: float) -> str:
    """Among the look-alikes of the detector label, the category whose typical width and height
    are closest to the measured ones (log-ratio distance, height weighted half)."""

    def cost(c: str) -> float:
        w, _, h = BY_ID[c].size
        return abs(math.log(width / w)) + 0.5 * abs(math.log(height / h))

    return min(LOOKALIKES.get(label, (label,)), key=cost)


def _snap_rotation(angle: float) -> float:
    """Nearest multiple of 90 degrees, in (-pi, pi]."""
    q = round(angle / (math.pi / 2)) * (math.pi / 2)
    snapped = math.atan2(math.sin(q), math.cos(q))
    return math.pi if snapped <= -math.pi + 1e-9 else snapped


def place(
    det: Detection,
    pose: CameraPose,
    image_size: tuple[int, int],
    focal_35mm: float,
    room: tuple[float, float],
    photo_index: int,
) -> FurnitureProposal | None:
    """One detection → a proposal in room coordinates, or None when it cannot be placed."""
    w_px, h_px = image_size
    k = Intrinsics.from_f35(w_px, h_px, focal_35mm)
    pitch = math.radians(pose.pitch_deg)
    x0, y0, x1, y1 = det.box
    bottom = y1 * h_px
    centre = _floor_hit((x0 + x1) / 2 * w_px, bottom, k, pitch, pose.height)
    left = _floor_hit(x0 * w_px, bottom, k, pitch, pose.height)
    right = _floor_hit(x1 * w_px, bottom, k, pitch, pose.height)
    if centre is None or left is None or right is None:
        return None
    cx, cz = centre
    measured_width = math.hypot(right[0] - left[0], right[1] - left[1])
    # Height: the top edge at the same horizontal distance as the floor contact.
    top = level_ray((x0 + x1) / 2 * w_px, y0 * h_px, k, pitch)
    rng = math.hypot(cx, cz)
    measured_height = pose.height + top[1] * rng / max(1e-6, math.hypot(top[0], top[2]))
    measured_width = min(max(measured_width, 0.2), 4.0)
    measured_height = min(max(measured_height, 0.2), 3.0)
    cat = BY_ID[refine_category(det.category, measured_width, measured_height)]
    # The contact point is the front of the piece: move half a typical depth away from the camera.
    _, depth, _ = cat.size
    cx += cx / rng * depth / 2
    cz += cz / rng * depth / 2
    # Camera frame → room frame.
    b = math.radians(pose.bearing_deg)
    fwd = (math.sin(b), -math.cos(b))
    right_v = (math.cos(b), math.sin(b))
    x = pose.x + cx * right_v[0] + cz * fwd[0]
    z = pose.z + cx * right_v[1] + cz * fwd[1]
    room_w, room_d = room
    # Facing: towards the camera, snapped to the room axes.
    rot = _snap_rotation(math.atan2(pose.x - x, pose.z - z))
    if cat.against_wall:
        walls = {  # distance from the wall, rotation facing into the room
            "north": (z, 0.0),
            "south": (room_d - z, math.pi),
            "west": (x, math.pi / 2),
            "east": (room_w - x, -math.pi / 2),
        }
        name, (gap, wall_rot) = min(walls.items(), key=lambda kv: kv[1][0])
        if gap - depth / 2 < WALL_SNAP:
            rot = wall_rot
            offset = depth / 2 + 0.02
            if name == "north":
                z = offset
            elif name == "south":
                z = room_d - offset
            elif name == "west":
                x = offset
            else:
                x = room_w - offset
    x = min(max(x, 0.05), room_w - 0.05)
    z = min(max(z, 0.05), room_d - 0.05)
    truncated = x0 < 0.01 or x1 > 0.99 or y1 > 0.99
    return FurnitureProposal(
        category=cat.id,
        x=round(x, 3),
        z=round(z, 3),
        rotation_y=round(rot, 4),
        width=round(measured_width, 3),
        depth=depth,
        height=round(measured_height, 3),
        confidence=round(det.score * (0.7 if truncated else 1.0), 3),
        photo_index=photo_index,
        box=tuple(round(v, 4) for v in det.box),  # type: ignore[arg-type]
    )


def merge(proposals: list[FurnitureProposal]) -> list[FurnitureProposal]:
    """Adjacent photos overlap at their edges: the same piece can be seen twice. Keep the most
    confident proposal among those closer than half the larger width (plus 0.3 m)."""
    kept: list[FurnitureProposal] = []
    for p in sorted(proposals, key=lambda p: -p.confidence):
        if all(math.hypot(p.x - q.x, p.z - q.z) >= 0.5 * max(p.width, q.width) + 0.3 for q in kept):
            kept.append(p)
    return kept
