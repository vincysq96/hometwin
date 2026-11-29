"""Stage-3 reconstruction: boundaries, geometry, room proposal, model handling."""

from __future__ import annotations

import hashlib
import json
import math
import sys
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from hometwin_worker.reconstruction import boundaries, depth, geometry, room

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "datasets" / "synthetic"))
import evaluate as ev
import generate as gen


def column(
    n: int = 120, ceiling_end: int = 25, floor_start: int = 85, noise: float = 0.0
) -> np.ndarray:
    v = np.arange(n, dtype=float)
    d = np.full(n, 0.4)
    d[:ceiling_end] = 0.4 + 0.02 * (ceiling_end - v[:ceiling_end])
    d[floor_start:] = 0.4 + 0.03 * (v[floor_start:] - floor_start)
    return d + np.random.default_rng(1).normal(0, noise, n)


def test_fit_column_finds_both_breakpoints() -> None:
    c, f, r = boundaries.fit_column(column(noise=0.002))
    assert abs(c - 25) <= 2
    assert abs(f - 85) <= 2
    assert r < 0.05


def test_fit_column_without_ceiling_or_with_wrong_slope() -> None:
    c, f, _ = boundaries.fit_column(column(ceiling_end=0))
    assert math.isnan(c)
    assert abs(f - 85) <= 2
    flat = np.full(100, 0.5)
    c2, f2, _ = boundaries.fit_column(flat)
    assert math.isnan(c2) or math.isnan(f2)


def spec_photo(
    w: float = 4.0,
    d: float = 5.0,
    h: float = 2.7,
    cam: tuple[float, float, float] = (2.0, 1.5, 2.6),
    yaw: float = 0.0,
    pitch: float = 0.0,
) -> dict:
    k = gen.intrinsics()
    return {
        "id": "t",
        "width": gen.WIDTH,
        "height": gen.HEIGHT,
        "room": {"w": w, "d": d, "h": h},
        "camera": {"position": list(cam), "yaw": yaw, "pitch": pitch, "roll": 0.0, "fovY": 90.0},
        "intrinsics": k,
    }


def analyse_oracle(photo: dict) -> geometry.PhotoGeometry:
    w, h = photo["width"] // 2, photo["height"] // 2
    inv = ev.oracle_inverse_depth(photo, w, h)
    k0 = photo["intrinsics"]
    k = geometry.Intrinsics(k0["fx"] / 2, k0["fy"] / 2, k0["cx"] / 2, k0["cy"] / 2)
    return geometry.analyse_photo(boundaries.detect(inv), k)


def test_oracle_level_photo_geometry_is_accurate() -> None:
    g = analyse_oracle(spec_photo())
    assert g.wall_distance == pytest.approx(2.6 / 1.5, rel=0.05)  # camera z / camera height
    assert g.ceiling_ratio == pytest.approx(2.7 / 1.5, rel=0.05)
    assert abs(g.pitch_deg) < 1.0
    assert g.left_distance == pytest.approx(2.0 / 1.5, rel=0.08)
    assert g.right_distance == pytest.approx(2.0 / 1.5, rel=0.08)
    assert abs(g.wall_angle_deg) < 3
    assert 0 < g.confidence <= 1


@pytest.mark.parametrize("pitch_deg", [4.0, -4.0])
def test_pitch_is_recovered_when_the_view_is_oblique(pitch_deg: float) -> None:
    # Known limit: for a perfectly frontal wall, pitch and distance are not separable from the
    # floor/ceiling lines alone; a slightly oblique view (as in real captures) makes them so.
    g = analyse_oracle(spec_photo(yaw=math.radians(15), pitch=math.radians(pitch_deg)))
    assert abs(g.pitch_deg - pitch_deg) < 2.0
    assert g.ceiling_ratio == pytest.approx(2.7 / 1.5, rel=0.08)


def test_four_photos_give_metric_room_with_one_measurement() -> None:
    w, d, h, cam = 4.0, 5.0, 2.7, (1.6, 1.5, 2.2)
    photos = [analyse_oracle(spec_photo(w, d, h, cam, yaw=j * math.pi / 2)) for j in range(4)]
    p = room.propose(room.TextSpec(height=2.7), photos)
    assert p.width.value == pytest.approx(w, rel=0.08)
    assert p.depth.value == pytest.approx(d, rel=0.08)
    assert p.height.source == "text"
    assert p.camera_height == pytest.approx(1.5, rel=0.08)
    assert p.width.source == "photos+text-scale"


def test_floor_not_visible_is_reported() -> None:
    b = boundaries.Boundaries(
        columns=np.arange(10.0),
        floor_rows=np.full(10, np.nan),
        ceiling_rows=np.full(10, 50.0),
        residual=np.zeros(10),
    )
    with pytest.raises(geometry.GeometryError, match="floor"):
        geometry.analyse_photo(b, geometry.Intrinsics(500, 500, 384, 512))


def test_fit_wall_prefers_the_frontal_wall_and_rejects_absurd_lines() -> None:
    rng = np.random.default_rng(0)
    front = np.stack([rng.uniform(-1, 1, 40), 2.0 + rng.normal(0, 0.01, 40)], axis=1)
    side = np.stack([np.full(25, 1.2), rng.uniform(0.5, 1.9, 25)], axis=1)  # a wall to the right
    dist, angle, inliers = geometry.fit_wall(np.concatenate([front, side]))
    assert dist == pytest.approx(2.0, rel=0.02)
    assert abs(angle) < 5
    assert inliers > 0.5
    with pytest.raises(geometry.GeometryError):
        geometry.fit_wall(np.array([[0.0, 1.0]]))
    with pytest.raises(geometry.GeometryError):
        geometry.fit_wall(
            np.stack([np.zeros(10), np.linspace(50, 60, 10)], axis=1)
        )  # only absurd lines


def test_intrinsics_from_35mm() -> None:
    k = geometry.Intrinsics.from_f35(768, 1024, 13)
    assert k.fx == pytest.approx(13 * 1280 / 43.27)
    assert (k.cx, k.cy) == (384, 512)


def pg(
    front: float,
    left: float | None = None,
    right: float | None = None,
    ceiling: float | None = 1.8,
    conf: float = 0.9,
) -> geometry.PhotoGeometry:
    return geometry.PhotoGeometry(front, left, right, ceiling, 0.0, 0.0, 0.9, 40, conf)


def test_propose_scale_sources_and_fallbacks() -> None:
    photos = [pg(1.0, 0.8, 1.2), pg(0.9), pg(2.0), pg(1.1)]
    by_width = room.propose(room.TextSpec(width=3.0), photos)
    assert by_width.width.source == "text"
    assert by_width.camera_height == pytest.approx(
        3.0 / 2.0
    )  # width = left+right, front pairs = 2.0
    assumed = room.propose(room.TextSpec(), photos)
    assert assumed.camera_height == 1.5
    assert assumed.depth.source == "photos+assumed-scale"
    assert any("1.5 m" in w for w in assumed.warnings)
    nothing = room.propose(room.TextSpec(), [None, None])
    assert nothing.width.source == "default"
    assert nothing.height.value == room.DEFAULT_CEILING
    weird = room.propose(room.TextSpec(height=9.0), photos)
    assert any("Implausible" in w for w in weird.warnings)
    only_text = room.propose(room.TextSpec(width=4, depth=5, height=2.6), [])
    assert (only_text.width.value, only_text.depth.value, only_text.height.value) == (4, 5, 2.6)
    by_depth = room.propose(room.TextSpec(depth=3.0), [pg(1.0), None, pg(1.0), None])
    assert by_depth.camera_height == pytest.approx(1.5)


def test_preprocess_keeps_aspect_and_patch_multiples() -> None:
    x, (w, h) = depth.preprocess(Image.new("RGB", (768, 1024), (120, 100, 90)))
    assert x.shape == (1, 3, h, w)
    assert h == 518
    assert w % 14 == 0
    assert h % 14 == 0
    assert x.dtype == np.float32


def test_ensure_model_verifies_checksums(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    payload = b"fake onnx bytes"
    src = tmp_path / "src.onnx"
    src.write_bytes(payload)
    lock = tmp_path / "lock.json"
    entry = {"file": "m.onnx", "url": src.as_uri(), "sha256": hashlib.sha256(payload).hexdigest()}
    lock.write_text(json.dumps({"models": {"m": entry}}))
    monkeypatch.setattr(depth, "LOCK", lock)
    monkeypatch.setenv("HOMETWIN_MODELS_DIR", str(tmp_path / "cache"))
    with pytest.raises(depth.ModelError, match="missing"):
        depth.ensure_model("m", download=False)
    path = depth.ensure_model("m")
    assert path.read_bytes() == payload
    assert depth.ensure_model("m", download=False) == path  # cached and verified
    entry["sha256"] = "0" * 64
    entry["file"] = "other.onnx"
    lock.write_text(json.dumps({"models": {"m": entry}}))
    with pytest.raises(depth.ModelError, match="Checksum"):
        depth.ensure_model("m")
    assert not (tmp_path / "cache" / "other.onnx").exists()


def test_lock_is_package_data_and_complete() -> None:
    lock = json.loads(depth.LOCK.read_text("utf8"))
    for entry in lock["models"].values():
        assert entry["url"].startswith("https://")
        assert len(entry["sha256"]) == 64
        assert entry["license"] == "Apache-2.0"


def test_fetch_all_and_models_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    payload = b"x"
    src = tmp_path / "a.onnx"
    src.write_bytes(payload)
    lock = tmp_path / "lock.json"
    entry = {"file": "a.onnx", "url": src.as_uri(), "sha256": hashlib.sha256(payload).hexdigest()}
    lock.write_text(json.dumps({"models": {"a": entry}}))
    monkeypatch.setattr(depth, "LOCK", lock)
    monkeypatch.setenv("HOMETWIN_MODELS_DIR", str(tmp_path / "m"))
    assert depth.fetch_all() == [tmp_path / "m" / "a.onnx"]
    monkeypatch.delenv("HOMETWIN_MODELS_DIR")
    assert depth.models_dir().name == ".models"  # source checkout default


def test_the_real_model_runs_if_present() -> None:
    try:
        path = depth.ensure_model("depth-anything-v2-small", download=False)
    except depth.ModelError:
        pytest.skip("model not downloaded (make models)")
    model = depth.DepthModel(path)
    out = model.inverse_depth(Image.new("RGB", (384, 512), (128, 128, 128)))
    assert out.ndim == 2
    assert np.isfinite(out).all()
