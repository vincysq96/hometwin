"""Job orchestration with in-memory adapters."""

from __future__ import annotations

from typing import Any

import pytest
from PIL import Image

from hometwin_worker.reconstruction import furniture, geometry
from hometwin_worker.reconstruction.job import (
    NO_FURNITURE_GEOMETRY,
    JobRecord,
    PhotoInfo,
    TransientError,
    run_job,
)


class Store:
    def __init__(self, status: str = "queued", rooms: list[dict[str, Any]] | None = None) -> None:
        self.job: dict[str, Any] = {
            "status": status,
            "request": {"rooms": rooms if rooms is not None else []},
            "attempts": 0,
            "progress": 0,
        }
        self.history: list[dict[str, Any]] = []
        self.photos = {
            f"p{i}": PhotoInfo(storage_key=f"k{i}", focal_35mm=None if i in (0, 2) else 13.0)
            for i in range(4)
        }

    def load(self, job_id: str) -> JobRecord | None:
        if job_id != "j1":
            return None
        return JobRecord("j1", self.job["status"], self.job["request"], self.job["attempts"])

    def update(self, job_id: str, **fields: Any) -> None:
        self.job.update(fields)
        self.history.append(fields)

    def photo_info(self, photo_ids: list[str]) -> dict[str, PhotoInfo]:
        return {p: self.photos[p] for p in photo_ids if p in self.photos}


class Photos:
    def __init__(self, fail_with: Exception | None = None) -> None:
        self.fail_with = fail_with

    def open(self, storage_key: str) -> Image.Image:
        if self.fail_with:
            raise self.fail_with
        return Image.new("RGB", (8, 8))


class Estimator:
    """Facing distances 1, 1.2, 2, 1.8 h; ceiling ratio 1.8; photo k3 fails."""

    def __init__(self) -> None:
        self.focals: list[float] = []

    def analyse(self, img: Image.Image, focal_35mm: float) -> geometry.PhotoGeometry:
        self.focals.append(focal_35mm)
        n = len(self.focals) - 1
        if n == 3:
            raise geometry.GeometryError("The floor is not visible")
        front = [1.0, 1.2, 2.0, 1.8][n]
        return geometry.PhotoGeometry(front, None, None, 1.8, 0.0, 0.0, 0.9, 40, 0.8)


ROOM = {
    "ref": "r1",
    "name": "Living",
    "type": "living",
    "height": 2.7,
    "photoIds": ["p0", "p1", "p2", "p3"],
}


def test_successful_job_produces_a_proposal_and_progress() -> None:
    store, est = Store(rooms=[ROOM]), Estimator()
    assert run_job("j1", store, Photos(), est) == "succeeded"
    job = store.job
    assert job["status"] == "succeeded"
    assert job["progress"] == 100
    assert job["attempts"] == 1
    room = job["result"]["rooms"][0]
    assert room["ref"] == "r1"
    assert room["height"] == {"value": 2.7, "source": "text", "confidence": 1.0}
    assert room["cameraHeight"] == pytest.approx(1.5)
    assert room["depth"]["value"] == pytest.approx((1.0 + 2.0) * 1.5)
    assert room["depth"]["source"] == "photos+text-scale"
    assert room["width"]["source"] == "default"  # photo 3 failed: no width pair
    assert [p["ok"] for p in room["photos"]] == [True, True, True, False]
    assert room["photos"][3]["error"] == "The floor is not visible"
    # Two photos lack EXIF focal length: the warning appears once (and the UI keys stay unique).
    assert sum("Focal length unknown" in w for w in room["warnings"]) == 1
    assert est.focals[0] == 13.0
    progress = [h["progress"] for h in store.history if "progress" in h]
    assert progress == sorted(progress)


def test_finished_jobs_are_not_recomputed() -> None:
    for status in ("succeeded", "failed"):
        store = Store(status=status, rooms=[ROOM])
        assert run_job("j1", store, Photos(), Estimator()) == status
        assert store.history == []
    assert run_job("other", Store(), Photos(), Estimator()) == "missing"


def test_redelivered_running_job_is_recomputed() -> None:
    store = Store(status="running", rooms=[ROOM])
    store.job["attempts"] = 1
    assert run_job("j1", store, Photos(), Estimator()) == "succeeded"
    assert store.job["attempts"] == 2


def test_transient_errors_propagate_for_retry_without_failing_the_job() -> None:
    store = Store(rooms=[ROOM])
    with pytest.raises(TransientError):
        run_job("j1", store, Photos(TransientError("s3 down")), Estimator())
    assert store.job["status"] == "running"


def test_unexpected_errors_fail_the_job_with_a_safe_message() -> None:
    store = Store(rooms=[ROOM])
    assert run_job("j1", store, Photos(ValueError("secret internals")), Estimator()) == "failed"
    assert store.job["error"] == "Reconstruction failed (internal error)"
    assert "secret" not in str(store.job)


def test_missing_photos_and_text_only_rooms() -> None:
    rooms = [
        {"ref": "a", "name": "Kitchen", "width": 3, "depth": 4, "photoIds": []},
        {"ref": "b", "name": "Gone", "photoIds": ["deleted"]},
    ]
    store = Store(rooms=rooms)
    assert run_job("j1", store, Photos(), Estimator()) == "succeeded"
    a, b = store.job["result"]["rooms"]
    assert (a["width"]["value"], a["depth"]["value"]) == (3, 4)
    assert b["photos"] == [{"photoId": "deleted", "ok": False, "error": "Photo no longer exists"}]


class Detector:
    """One sofa near the bottom centre of every photo."""

    def __init__(self) -> None:
        self.calls = 0

    def detect(self, img: Image.Image) -> list[furniture.Detection]:
        self.calls += 1
        return [furniture.Detection("sofa", 0.8, (0.3, 0.55, 0.7, 0.75))]


def test_furniture_is_detected_placed_and_merged_when_requested() -> None:
    store, det = Store(rooms=[{**ROOM, "detectFurniture": True}]), Detector()
    assert run_job("j1", store, Photos(), Estimator(), det) == "succeeded"
    room = store.job["result"]["rooms"][0]
    assert det.calls == 3  # the photo whose geometry failed has no camera pose
    pieces = room["furniture"]
    assert 1 <= len(pieces) <= 3
    for p in pieces:
        assert p["category"] == "sofa"
        assert p["photoId"] in {"p0", "p1", "p2"}
        x, z = p["position"]
        assert 0 < x < room["width"]["value"]
        assert 0 < z < room["depth"]["value"]
        assert set(p["size"]) == {"width", "depth", "height"}
        assert p["box"] == [0.3, 0.55, 0.7, 0.75]
    stages = [h["stage"] for h in store.history if "stage" in h]
    assert "furniture" in stages
    progress = [h["progress"] for h in store.history if "progress" in h]
    assert progress == sorted(progress)
    assert progress[-1] == 100


def test_furniture_is_skipped_without_the_flag_or_without_geometry() -> None:
    store, det = Store(rooms=[ROOM]), Detector()
    run_job("j1", store, Photos(), Estimator(), det)
    assert det.calls == 0
    assert "furniture" not in store.job["result"]["rooms"][0]

    class Failing:
        def analyse(self, img: Image.Image, focal_35mm: float) -> geometry.PhotoGeometry:
            raise geometry.GeometryError("no floor")

    store = Store(rooms=[{**ROOM, "detectFurniture": True}])
    assert run_job("j1", store, Photos(), Failing(), det) == "succeeded"
    room = store.job["result"]["rooms"][0]
    assert det.calls == 0
    assert "furniture" not in room
    assert NO_FURNITURE_GEOMETRY in room["warnings"]


def test_lazy_detector_loads_the_model_once(monkeypatch: pytest.MonkeyPatch) -> None:
    from hometwin_worker import tasks

    loads: list[int] = []

    def fake_default() -> Detector:
        loads.append(1)
        return Detector()

    monkeypatch.setattr(furniture, "default_detector", fake_default)
    lazy = tasks.LazyDetector()
    assert loads == []
    lazy.detect(Image.new("RGB", (4, 4)))
    lazy.detect(Image.new("RGB", (4, 4)))
    assert loads == [1]
