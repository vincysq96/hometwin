"""Stage 4 (furniture) pure functions: prompt encoding, post-processing, poses, placement."""

from __future__ import annotations

import math
from dataclasses import replace
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from hometwin_worker.reconstruction import furniture
from hometwin_worker.reconstruction.furniture import CameraPose, Detection
from hometwin_worker.reconstruction.geometry import Intrinsics, PhotoGeometry

# Reference ids produced by the official `tokenizers` library (tokenizer.json of the pinned
# Grounding DINO export) for the same prompts: our WordPiece must match them exactly.
REFERENCE_PROMPT = [
    "sofa",
    "armchair",
    "chair",
    "dining table",
    "coffee table",
    "shelf",
    "bed",
    "nightstand",
    "stool",
    "side table",
    "desk",
    "cabinet",
]
REFERENCE_IDS = [
    101, 10682, 1012, 29372, 1012, 3242, 1012, 7759, 2795, 1012, 4157, 2795, 1012, 11142, 1012,
    2793, 1012, 23135, 1012, 14708, 1012, 2217, 2795, 1012, 4624, 1012, 5239, 1012, 102,
]  # fmt: skip
REFERENCE_BOOKSHELF = [2808, 16001, 2546]


def _toy_vocab() -> dict[str, int]:
    words = ["[PAD]", "[UNK]", "[CLS]", "[SEP]", ".", "book", "##shel", "##f", "sofa", "table"]
    return {w: i for i, w in enumerate(words)}


def test_wordpiece_longest_match_and_unknown() -> None:
    v = _toy_vocab()
    assert furniture.wordpiece("bookshelf", v) == [5, 6, 7]
    assert furniture.wordpiece("sofa", v) == [8]
    assert furniture.wordpiece("lamp", v) == [1]  # no piece matches → [UNK]


def test_encode_prompt_spans() -> None:
    ids, spans = furniture.encode_prompt(["sofa", "Bookshelf", "table"], _toy_vocab())
    assert ids.tolist() == [[2, 8, 4, 5, 6, 7, 4, 9, 4, 3]]
    assert spans == [(1, 2), (3, 6), (7, 8)]


def test_encode_prompt_matches_the_reference_tokenizer() -> None:
    vocab_path = Path(__file__).resolve().parents[1] / ".models" / "grounding-dino-tiny-vocab.txt"
    if not vocab_path.exists():
        pytest.skip("run `make models` first")
    vocab = furniture.load_vocab(vocab_path)
    ids, _ = furniture.encode_prompt(REFERENCE_PROMPT, vocab)
    assert ids.tolist() == [REFERENCE_IDS]
    assert furniture.wordpiece("bookshelf", vocab) == REFERENCE_BOOKSHELF


def _logits(rows: list[dict[int, float]], n_queries: int = 6, n_tokens: int = 12) -> np.ndarray:
    out = np.full((n_queries, n_tokens), -10.0)
    for q, tokens in enumerate(rows):
        for t, value in tokens.items():
            out[q, t] = value
    return out


def test_postprocess_threshold_labels_nms_and_surface_filter() -> None:
    cats = furniture.CATEGORIES[:3]  # sofa, armchair, chair
    spans = [(1, 2), (3, 4), (5, 6)]
    logits = _logits(
        [
            {1: 2.0},  # sofa 0.88
            {5: 1.0, 1: 0.5},  # chair 0.73, same box as the sofa → suppressed by NMS
            {3: 0.8},  # armchair 0.69
            {1: 3.0},  # sofa, but as wide as the image (floor) → dropped
            {5: -2.0},  # below threshold
        ]
    )
    boxes = np.array(
        [
            [0.5, 0.8, 0.4, 0.3],
            [0.5, 0.8, 0.4, 0.3],
            [0.2, 0.7, 0.2, 0.2],
            [0.5, 0.9, 1.0, 0.2],
            [0.8, 0.5, 0.1, 0.1],
            [0.8, 0.5, 0.1, 0.1],
        ]
    )
    dets = furniture.postprocess(logits, boxes, spans, cats, threshold=0.35)
    assert [d.category for d in dets] == ["sofa", "armchair"]
    assert dets[0].score == pytest.approx(0.881, abs=1e-3)
    assert dets[0].box == pytest.approx((0.3, 0.65, 0.7, 0.95))


def test_preprocess_shape_and_normalisation() -> None:
    from PIL import Image

    x = furniture.preprocess(Image.new("RGB", (30, 40), (124, 116, 104)))
    assert x.shape == (1, 3, 800, 800)
    assert float(np.abs(x).max()) < 0.01  # the ImageNet mean colour maps to ~0


def _geom(distance: float, angle: float = 0.0, pitch: float = 0.0) -> PhotoGeometry:
    return PhotoGeometry(distance, None, None, 1.8, pitch, angle, 0.9, 40, 0.8)


def test_camera_poses_ratio_bearing_and_missing_photos() -> None:
    photos = [_geom(1.0, 5.0), _geom(2.0, -3.0), _geom(3.0), None]
    poses = furniture.camera_poses(photos, width=6.0, depth=4.0, camera_h=1.5)
    p0, p1, p2, p3 = poses
    assert p3 is None
    assert p0 is not None
    assert p1 is not None
    assert p2 is not None
    assert p0.z == pytest.approx(4.0 * 1.0 / 4.0)  # north 1, south 3 → a quarter of the depth
    assert p0.x == pytest.approx(6.0 - 2.0 * 1.5)  # only the east wall is known
    assert p0.bearing_deg == pytest.approx(355.0)
    assert p1.bearing_deg == pytest.approx(93.0)
    assert p2.bearing_deg == pytest.approx(180.0)


def test_axis_position_fallbacks() -> None:
    assert furniture._axis_position(None, None, 5.0, 1.5) == 2.5
    assert furniture._axis_position(1.0, None, 5.0, 1.5) == 1.5
    assert furniture._axis_position(10.0, None, 5.0, 1.5) == 5.0


# --- Placement round trip: project a known piece into a virtual camera, then place it -------

W, H, F35 = 768, 1024, 13.0


def _project(pose: CameraPose, p: tuple[float, float, float]) -> tuple[float, float]:
    """Room point (x, y up, z) → pixel, inverse of the placement maths."""
    k = Intrinsics.from_f35(W, H, F35)
    b = math.radians(pose.bearing_deg)
    dx, dz = p[0] - pose.x, p[2] - pose.z
    xl = dx * math.cos(b) + dz * math.sin(b)  # level camera frame: right, up, forward
    zl = dx * math.sin(b) - dz * math.cos(b)
    yl = p[1] - pose.height
    c, s = math.cos(math.radians(pose.pitch_deg)), math.sin(math.radians(pose.pitch_deg))
    xc, yc, zc = xl, c * yl - s * zl, s * yl + c * zl
    return k.cx + k.fx * xc / zc, k.cy - k.fy * yc / zc


def _box_for(
    pose: CameraPose,
    centre: tuple[float, float],
    width: float,
    depth: float,
    height: float,
    bottom_y: float = 0.0,
) -> tuple[float, float, float, float]:
    """Image box of a piece whose front (towards the camera) is depth/2 from its centre; its
    bottom at `bottom_y` above the floor (wall-mounted pieces)."""
    vx, vz = centre[0] - pose.x, centre[1] - pose.z
    n = math.hypot(vx, vz)
    ux, uz = vx / n, vz / n
    front = (centre[0] - ux * depth / 2, centre[1] - uz * depth / 2)
    perp = (-uz, ux)
    y0 = bottom_y
    left = _project(pose, (front[0] - perp[0] * width / 2, y0, front[1] - perp[1] * width / 2))
    right = _project(pose, (front[0] + perp[0] * width / 2, y0, front[1] + perp[1] * width / 2))
    bottom = _project(pose, (front[0], y0, front[1]))
    top = _project(pose, (front[0], y0 + height, front[1]))
    xs = sorted([left[0], right[0]])
    return (xs[0] / W, top[1] / H, xs[1] / W, bottom[1] / H)


@pytest.mark.parametrize("bearing", [0.0, 90.0, 183.0, 268.0])
def test_place_free_standing_piece_round_trip(bearing: float) -> None:
    pose = CameraPose(x=3.0, z=2.5, bearing_deg=bearing, pitch_deg=3.0, height=1.5)
    b = math.radians(bearing)
    centre = (
        3.0 + 2.0 * math.sin(b) + 0.3 * math.cos(b),
        2.5 - 2.0 * math.cos(b) + 0.3 * math.sin(b),
    )
    w, d, h = 1.1, furniture.BY_ID["coffee-table"].size[1], 0.45
    box = _box_for(pose, centre, w, d, h)
    got = furniture.place(Detection("coffee-table", 0.8, box), pose, (W, H), F35, (6.0, 5.0), 2)
    assert got is not None
    assert got.x == pytest.approx(centre[0], abs=0.05)
    assert got.z == pytest.approx(centre[1], abs=0.05)
    assert got.width == pytest.approx(w, rel=0.05)
    assert got.height == pytest.approx(h, rel=0.05)
    assert got.confidence == 0.8
    assert got.photo_index == 2
    # Faces the camera, snapped to the room axes.
    assert min(abs(got.rotation_y - r) for r in (0.0, math.pi / 2, math.pi, -math.pi / 2)) < 1e-3


def test_place_snaps_wall_pieces_and_faces_into_the_room() -> None:
    pose = CameraPose(x=3.0, z=2.5, bearing_deg=0.0, pitch_deg=0.0, height=1.5)
    depth = furniture.BY_ID["sofa"].size[1]
    box = _box_for(pose, (2.5, depth / 2 + 0.15), 2.0, depth, 0.8)
    got = furniture.place(Detection("sofa", 0.6, box), pose, (W, H), F35, (6.0, 5.0), 0)
    assert got is not None
    assert got.z == pytest.approx(depth / 2 + 0.02)  # back against the north wall
    assert got.rotation_y == 0.0  # front faces south, into the room
    depth = furniture.BY_ID["cabinet"].size[1]
    for bearing, rot in ((90.0, -math.pi / 2), (180.0, math.pi), (270.0, math.pi / 2)):
        b = math.radians(bearing)
        reach = (3.0 if bearing != 180 else 2.5) - depth / 2 - 0.1
        centre = (3.0 + reach * math.sin(b), 2.5 - reach * math.cos(b))
        p = CameraPose(3.0, 2.5, bearing, 0.0, 1.5)
        got = furniture.place(
            Detection("cabinet", 0.6, _box_for(p, centre, 1.6, depth, 0.8)),
            p,
            (W, H),
            F35,
            (6.0, 5.0),
            1,
        )
        assert got is not None
        assert got.rotation_y == pytest.approx(rot, abs=1e-3)


@pytest.mark.parametrize(
    ("label", "catalogue", "mount", "width", "height"),
    [
        ("kitchen-wall", "kitchen", 1.45, 0.6, 0.72),  # bottom edge above the camera (1.3 m)
        ("tv", "media", 1.0, 1.23, 0.71),
        ("radiator", "radiator", 0.12, 0.8, 0.6),
    ],
)
def test_place_wall_mounted_pieces_on_their_plane(
    label: str, catalogue: str, mount: float, width: float, height: float
) -> None:
    """M10: the bottom edge of a wall unit, a television or a radiator is not on the floor."""
    pose = CameraPose(x=3.0, z=2.5, bearing_deg=0.0, pitch_deg=2.0, height=1.3)
    depth = furniture.BY_ID[label].size[1]
    centre = (2.7, depth / 2 + 0.02)
    box = _box_for(pose, centre, width, depth, height, bottom_y=mount)
    got = furniture.place(Detection(label, 0.7, box), pose, (W, H), F35, (6.0, 5.0), 0)
    assert got is not None
    assert got.category == catalogue
    assert got.x == pytest.approx(centre[0], abs=0.05)
    assert got.z == pytest.approx(centre[1], abs=0.05)
    assert got.width == pytest.approx(width, rel=0.05)
    assert got.height == pytest.approx(height, rel=0.05)


def test_categories_are_consistent() -> None:
    """Look-alikes only name known categories; several detector categories may share one
    catalogue category (M10), and every catalogue category is a real one."""
    for label, options in furniture.LOOKALIKES.items():
        assert label in furniture.BY_ID
        assert label in options
        assert all(o in furniture.BY_ID for o in options)
    catalogue = {c.catalogue for c in furniture.CATEGORIES}
    assert {"kitchen", "appliance", "media", "radiator", "rug"} <= catalogue
    assert furniture.BY_ID["fridge"].catalogue == "appliance"
    assert furniture.BY_ID["sofa"].catalogue == "sofa"
    # A plane above the camera is reached only by rays going up.
    k = Intrinsics.from_f35(W, H, F35)
    assert furniture._floor_hit(k.cx, k.cy + 200, k, 0.0, -0.2) is None
    assert furniture._floor_hit(k.cx, k.cy - 200, k, 0.0, -0.2) is not None


def test_place_rejects_boxes_above_the_horizon_and_flags_truncation() -> None:
    pose = CameraPose(x=3.0, z=2.5, bearing_deg=0.0, pitch_deg=0.0, height=1.5)
    above = Detection("shelf", 0.9, (0.3, 0.1, 0.6, 0.4))  # bottom edge above the horizon
    assert furniture.place(above, pose, (W, H), F35, (6.0, 5.0), 0) is None
    cut = Detection("chair", 0.5, (0.0, 0.6, 0.2, 0.8))
    got = furniture.place(cut, pose, (W, H), F35, (6.0, 5.0), 0)
    assert got is not None
    assert got.confidence == pytest.approx(0.35)
    assert 0.05 <= got.x <= 5.95
    assert 0.05 <= got.z <= 4.95


def _prop(x: float, z: float, conf: float, width: float = 1.0) -> furniture.FurnitureProposal:
    return furniture.FurnitureProposal("sofa", x, z, 0.0, width, 0.9, 0.8, conf, 0, (0, 0, 1, 1))


def test_merge_keeps_the_most_confident_duplicate() -> None:
    kept = furniture.merge([_prop(1.0, 1.0, 0.5), _prop(1.3, 1.1, 0.7), _prop(4.0, 1.0, 0.4)])
    assert [(p.x, p.confidence) for p in kept] == [(1.3, 0.7), (4.0, 0.4)]


def test_merge_keeps_a_wall_unit_over_a_base_unit() -> None:
    base = replace(_prop(1.0, 0.3, 0.6), category="kitchen")
    wall = replace(_prop(1.05, 0.2, 0.5), category="kitchen", mount=1.45)
    assert furniture.merge([base, wall]) == [base, wall]


def test_split_runs_turns_a_kitchen_row_into_units() -> None:
    row = replace(_prop(2.0, 0.31, 0.7, width=2.35), category="kitchen")
    units = furniture.split_runs([row, _prop(3.0, 3.0, 0.5, width=2.0)])
    assert [(u.x, u.width) for u in units[:4]] == [
        (pytest.approx(1.119), 0.588),
        (pytest.approx(1.706), 0.588),
        (pytest.approx(2.294), 0.588),
        (pytest.approx(2.881), 0.588),
    ]
    assert all(u.z == pytest.approx(0.31) for u in units[:4])
    assert units[4].category == "sofa"  # only kitchens are split
    assert units[4].width == 2.0
    # Along the wall it stands against: a run on the west wall (turned 90°) goes north-south.
    west = replace(row, x=0.31, z=2.0, rotation_y=math.pi / 2)
    assert {round(u.x, 3) for u in furniture.split_runs([west])} == {0.31}
    assert furniture.split_runs([replace(row, width=0.8)]) == [replace(row, width=0.8)]


@pytest.mark.parametrize(
    ("label", "width", "height", "expected"),
    [
        ("sofa", 0.9, 1.0, "armchair"),  # "a small sofa" is an armchair
        ("armchair", 2.2, 0.8, "sofa"),
        ("cabinet", 1.1, 2.0, "shelf"),
        ("dining-table", 0.5, 0.6, "nightstand"),
        ("dining-table", 2.0, 0.85, "dining-table"),
        ("bed", 0.5, 0.5, "bed"),  # no look-alikes: the label stays
    ],
)
def test_refine_category_by_measured_size(
    label: str, width: float, height: float, expected: str
) -> None:
    assert furniture.refine_category(label, width, height) == expected


def test_place_uses_the_refined_category() -> None:
    pose = CameraPose(x=3.0, z=2.5, bearing_deg=0.0, pitch_deg=0.0, height=1.5)
    depth = furniture.BY_ID["armchair"].size[1]
    box = _box_for(pose, (3.0, depth / 2 + 0.1), 0.85, depth, 1.0)
    got = furniture.place(Detection("sofa", 0.7, box), pose, (W, H), F35, (6.0, 5.0), 0)
    assert got is not None
    assert got.category == "armchair"


def test_real_detector_finds_the_sofa_in_the_fixture_photo() -> None:
    """Integration: pinned Grounding DINO on a CC0 synthetic photo (skipped without models)."""
    from PIL import Image

    from hometwin_worker.reconstruction import depth

    root = Path(__file__).resolve().parents[3]
    photo = root / "apps/web/e2e/fixtures/furnished-room/wall-3.jpg"  # west wall: the sofa
    try:
        detector = furniture.Detector(
            depth.ensure_model("grounding-dino-tiny-int8", download=False),
            depth.ensure_model("grounding-dino-tiny-vocab", download=False),
        )
    except depth.ModelError:
        pytest.skip("run `make models` first")
    dets = detector.detect(Image.open(photo))
    sofas = [d for d in dets if d.category == "sofa"]
    assert sofas
    assert sofas[0].score > 0.5
    # Where the sofa is in the image (checked by eye; values from the evaluation cache).
    assert furniture._iou(sofas[0].box, (0.573, 0.568, 0.948, 0.733)) > 0.8


def test_categories_below_target_are_not_proposed() -> None:
    dets = [
        furniture.Detection("wardrobe", 0.5, (0.1, 0.1, 0.4, 0.9)),
        furniture.Detection("kitchen", 0.6, (0.4, 0.5, 0.8, 0.9)),
        furniture.Detection("radiator", 0.4, (0.1, 0.6, 0.3, 0.8)),
    ]
    assert [d.category for d in furniture.proposed(dets)] == ["wardrobe", "radiator"]
    assert set(furniture.BY_ID) >= furniture.NOT_DETECTED
    assert not {c.id for c in furniture.PROMPT} & furniture.NOT_IN_PROMPT
    assert "wardrobe" in {c.id for c in furniture.PROMPT}


def test_detector_labels_come_from_the_prompt_it_encodes() -> None:
    models = Path(__file__).resolve().parents[1] / ".models"
    model = models / "grounding-dino-tiny-int8.onnx"
    vocab = models / "grounding-dino-tiny-vocab.txt"
    if not model.exists() or not vocab.exists():
        pytest.skip("run `make models` first")
    detector = furniture.Detector(model, vocab, threshold=0.0)  # every query yields a label
    assert len(detector._spans) == len(furniture.PROMPT)
    found = detector.detect(Image.new("RGB", (600, 800), (200, 190, 180)))
    assert {d.category for d in found} <= {c.id for c in furniture.PROMPT}
