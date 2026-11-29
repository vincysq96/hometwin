"""Monocular depth with Depth Anything V2 Small (Apache-2.0) on ONNX Runtime CPU (ADR 0013)."""

from __future__ import annotations

import hashlib
import json
import os
import urllib.request
from functools import cache
from pathlib import Path
from typing import Any

import numpy as np
from numpy.typing import NDArray
from PIL import Image

# Shipped as package data so it is found in non-editable (production) installs too.
LOCK = Path(__file__).with_name("models.lock.json")
PATCH = 14
TARGET_LONG = 518
MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)


class ModelError(RuntimeError):
    pass


def models_dir() -> Path:
    """HOMETWIN_MODELS_DIR, else apps/worker/.models in a source checkout."""
    configured = os.environ.get("HOMETWIN_MODELS_DIR")
    if configured:
        return Path(configured)
    checkout = Path(__file__).resolve().parents[3]
    if not (checkout / "pyproject.toml").exists():
        raise ModelError("HOMETWIN_MODELS_DIR is not set")
    return checkout / ".models"


def _lock() -> dict[str, Any]:
    data: dict[str, Any] = json.loads(LOCK.read_text("utf8"))
    return data


def ensure_model(name: str, download: bool = True) -> Path:
    """Return the verified local path of a model listed in models.lock.json."""
    entry = _lock()["models"][name]
    path = models_dir() / str(entry["file"])
    if path.exists() and hashlib.sha256(path.read_bytes()).hexdigest() == entry["sha256"]:
        return path
    if not download:
        raise ModelError(f"Model {name} missing; run `make models`")
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".part")
    with urllib.request.urlopen(entry["url"], timeout=120) as resp:  # noqa: S310 - pinned https URL
        tmp.write_bytes(resp.read())
    digest = hashlib.sha256(tmp.read_bytes()).hexdigest()
    if digest != entry["sha256"]:
        tmp.unlink()
        raise ModelError(f"Checksum mismatch for {name}: {digest}")
    tmp.replace(path)
    return path


def preprocess(img: Image.Image) -> tuple[NDArray[np.float32], tuple[int, int]]:
    """Resize keeping aspect (long side 518, both sides multiples of 14), normalise to NCHW."""
    w, h = img.size
    scale = TARGET_LONG / max(w, h)
    nw = max(PATCH, round(w * scale / PATCH) * PATCH)
    nh = max(PATCH, round(h * scale / PATCH) * PATCH)
    arr = (
        np.asarray(img.convert("RGB").resize((nw, nh), Image.Resampling.BICUBIC), dtype=np.float32)
        / 255.0
    )
    arr = (arr - MEAN) / STD
    return arr.transpose(2, 0, 1)[None].astype(np.float32), (nw, nh)


class DepthModel:
    """Lazy-loaded session; outputs relative inverse depth at model resolution."""

    def __init__(self, path: Path) -> None:
        import onnxruntime as ort

        opts = ort.SessionOptions()
        opts.intra_op_num_threads = int(os.environ.get("HOMETWIN_ORT_THREADS", os.cpu_count() or 4))
        self._session = ort.InferenceSession(str(path), opts, providers=["CPUExecutionProvider"])
        self._input = self._session.get_inputs()[0].name

    def inverse_depth(self, img: Image.Image) -> NDArray[np.float64]:
        x, _ = preprocess(img)
        out = self._session.run(None, {self._input: x})[0]
        return np.asarray(out[0], dtype=np.float64)


@cache
def default_model() -> DepthModel:
    return DepthModel(ensure_model("depth-anything-v2-small"))


def fetch_all() -> list[Path]:
    """Download and verify every model in the lock (used by `make models` and the image build)."""
    return [ensure_model(name) for name in _lock()["models"]]


if __name__ == "__main__":  # pragma: no cover - thin CLI
    for p in fetch_all():
        print(f"ok {p}")
