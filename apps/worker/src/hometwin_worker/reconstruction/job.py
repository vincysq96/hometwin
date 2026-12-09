"""Reconstruction job orchestration (framework-free; Celery task and adapters wire it up).

Stage 3 (room size from photos, M2) always runs; stage 4 (furniture, M3) runs for rooms whose
request sets detectFurniture and needs the stage-3 scale and camera geometry.

State machine (persisted in PostgreSQL, the source of truth — ADR 0005):
queued → running → succeeded | failed. Redelivery of a finished job is a no-op; redelivery of a
running job (worker crash) recomputes from scratch, which is safe because every stage is pure.
Transient infrastructure errors propagate (Celery retries); everything else fails the job with a
safe message.
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from dataclasses import asdict, dataclass
from typing import Any, Protocol

from PIL import Image

from . import boundaries, furniture, geometry, room

log = logging.getLogger("hometwin.worker.reconstruction")
DEFAULT_F35 = 13.0  # the capture guide asks for the ultra-wide (0.5x) lens
TERMINAL = {"succeeded", "failed"}


FOCAL_WARNING = "Focal length unknown: assumed the 0.5x wide lens (13 mm)"
NO_FURNITURE_GEOMETRY = "Furniture not placed: the room could not be measured from the photos"


class TransientError(Exception):
    """Infrastructure hiccup (database, object storage): retry the task."""


@dataclass(frozen=True, slots=True)
class JobRecord:
    id: str
    status: str
    request: dict[str, Any]
    attempts: int


@dataclass(frozen=True, slots=True)
class PhotoInfo:
    storage_key: str
    focal_35mm: float | None


class JobStore(Protocol):
    def load(self, job_id: str) -> JobRecord | None: ...
    def update(self, job_id: str, **fields: Any) -> None: ...
    def photo_info(self, photo_ids: list[str]) -> dict[str, PhotoInfo]: ...


class PhotoSource(Protocol):
    def open(self, storage_key: str) -> Image.Image: ...


class Estimator(Protocol):
    def analyse(self, img: Image.Image, focal_35mm: float) -> geometry.PhotoGeometry: ...


class FurnitureDetector(Protocol):
    def detect(self, img: Image.Image) -> list[furniture.Detection]: ...


class DepthEstimator:
    """Depth Anything V2 → boundaries → single-view geometry (ADR 0013)."""

    def __init__(self, model: Any) -> None:
        self._model = model

    def analyse(self, img: Image.Image, focal_35mm: float) -> geometry.PhotoGeometry:
        inv = self._model.inverse_depth(img)
        h, w = inv.shape
        k0 = geometry.Intrinsics.from_f35(img.width, img.height, focal_35mm)
        k = geometry.Intrinsics(
            k0.fx * w / img.width,
            k0.fy * h / img.height,
            k0.cx * w / img.width,
            k0.cy * h / img.height,
        )
        return geometry.analyse_photo(boundaries.detect(inv), k)


def _dimension(d: room.Dimension) -> dict[str, Any]:
    return {"value": d.value, "source": d.source, "confidence": d.confidence}


def _piece(p: furniture.FurnitureProposal, photo_id: str) -> dict[str, Any]:
    return {
        "category": p.category,
        "position": [p.x, p.z],
        "rotationY": p.rotation_y,
        "size": {"width": p.width, "depth": p.depth, "height": p.height},
        "confidence": p.confidence,
        "photoId": photo_id,
        "box": list(p.box),
    }


def _furniture(
    detector: FurnitureDetector,
    loaded: list[tuple[str, Image.Image, float] | None],
    per_photo: list[geometry.PhotoGeometry | None],
    proposal: room.RoomProposal,
    on_photo: Callable[[], None],
) -> list[dict[str, Any]]:
    """Detect in every usable photo, place on the plan, merge duplicates (photos overlap)."""
    camera_h = proposal.camera_height or room.DEFAULT_CAMERA_HEIGHT
    dims = (proposal.width.value, proposal.depth.value)
    poses = furniture.camera_poses(per_photo, dims[0], dims[1], camera_h)
    placed: list[furniture.FurnitureProposal] = []
    photo_ids: list[str] = []
    for j, item in enumerate(loaded):
        pose = poses[j] if j < len(poses) else None
        if item is not None and pose is not None:
            photo_id, img, focal = item
            for det in furniture.proposed(detector.detect(img)):
                p = furniture.place(det, pose, img.size, focal, dims, j)
                if p is not None:
                    placed.append(p)
            photo_ids.append(photo_id)
        else:
            photo_ids.append("")
        on_photo()
    return [
        _piece(p, photo_ids[p.photo_index]) for p in furniture.split_runs(furniture.merge(placed))
    ]


def _room(
    r: dict[str, Any],
    info: dict[str, PhotoInfo],
    photos: PhotoSource,
    estimator: Estimator,
    detector: FurnitureDetector | None,
    step: Callable[[str], None],
) -> dict[str, Any]:
    """Stage 3 for one room, then stage 4 when a detector is given (the room asked for it)."""
    per_photo: list[geometry.PhotoGeometry | None] = []
    loaded: list[tuple[str, Image.Image, float] | None] = []
    photo_reports = []
    warnings: list[str] = []
    for pid in r.get("photoIds", []):
        meta = info.get(pid)
        report: dict[str, Any] = {"photoId": pid, "ok": False}
        if meta is None:
            report["error"] = "Photo no longer exists"
            per_photo.append(None)
            loaded.append(None)
        else:
            focal = meta.focal_35mm or DEFAULT_F35
            if meta.focal_35mm is None and FOCAL_WARNING not in warnings:
                warnings.append(FOCAL_WARNING)
            img = photos.open(meta.storage_key)
            loaded.append((pid, img, focal))
            try:
                g = estimator.analyse(img, focal)
                per_photo.append(g)
                report.update(
                    ok=True,
                    **{k: round(v, 3) if isinstance(v, float) else v for k, v in asdict(g).items()},
                )
            except geometry.GeometryError as exc:
                per_photo.append(None)
                report["error"] = str(exc)
        photo_reports.append(report)
        step("layout")
    text = room.TextSpec(width=r.get("width"), depth=r.get("depth"), height=r.get("height"))
    proposal = room.propose(text, per_photo)
    pieces: list[dict[str, Any]] | None = None
    if detector is not None:
        if proposal.camera_height is None:
            warnings.append(NO_FURNITURE_GEOMETRY)
            for _ in loaded:
                step("furniture")
        else:
            pieces = _furniture(detector, loaded, per_photo, proposal, lambda: step("furniture"))
    out: dict[str, Any] = {
        "ref": r["ref"],
        "name": r["name"],
        "type": r.get("type", "other"),
        "width": _dimension(proposal.width),
        "depth": _dimension(proposal.depth),
        "height": _dimension(proposal.height),
        "cameraHeight": proposal.camera_height,
        "warnings": warnings + proposal.warnings,
        "photos": photo_reports,
    }
    if pieces is not None:
        out["furniture"] = pieces
    return out


def run_job(
    job_id: str,
    store: JobStore,
    photos: PhotoSource,
    estimator: Estimator,
    detector: FurnitureDetector | None = None,
) -> str:
    job = store.load(job_id)
    if job is None:
        log.warning("job_missing", extra={"job_id": job_id})
        return "missing"
    if job.status in TERMINAL:
        return job.status
    rooms_req: list[dict[str, Any]] = job.request.get("rooms", [])
    store.update(
        job_id, status="running", stage="photos", progress=2, attempts=job.attempts + 1, error=None
    )
    try:
        all_ids = [pid for r in rooms_req for pid in r.get("photoIds", [])]
        info = store.photo_info(all_ids)
        steps = len(all_ids) + sum(
            len(r.get("photoIds", [])) for r in rooms_req if r.get("detectFurniture")
        )
        total, done = max(1, steps), 0

        def step(stage: str) -> None:
            nonlocal done
            done += 1
            store.update(job_id, stage=stage, progress=min(95, 5 + int(90 * done / total)))

        rooms_out = [
            _room(r, info, photos, estimator, detector if r.get("detectFurniture") else None, step)
            for r in rooms_req
        ]
    except TransientError:
        raise
    except Exception:
        log.exception("reconstruction_failed", extra={"job_id": job_id})
        store.update(
            job_id, status="failed", stage="failed", error="Reconstruction failed (internal error)"
        )
        return "failed"
    store.update(
        job_id,
        status="succeeded",
        stage="done",
        progress=100,
        result={"version": 1, "rooms": rooms_out},
    )
    return "succeeded"
