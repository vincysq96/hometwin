"""Plan-reading job (M8): one picture of a floor-plan drawing → strokes (+ an optional model reading).

Same state machine and table as the photo reconstruction jobs (ADR 0005); the request carries
`kind: "plan"`. The classic reading always runs; the vision model runs only when the
administrator configured one and the user's request allows it (`useModel`). A model failure
never fails the job: the result says the model was not used and why (a stable code).
"""

from __future__ import annotations

import logging
from typing import Any, Protocol

from PIL import Image

from ..reconstruction.job import JobStore, PhotoSource, TransientError
from .drawing import DrawingReading, read_drawing

log = logging.getLogger("hometwin.worker.plan")
TERMINAL = {"succeeded", "failed"}


class ModelUnavailable(Exception):
    """The model could not read the drawing; `code` is stable for the web."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


class PlanModel(Protocol):
    name: str

    def read(self, sheet: Image.Image) -> dict[str, Any]:
        """Rooms, dimensions and openings in the sheet's pixels (see `vision.py`)."""
        ...


def _result(reading: DrawingReading) -> dict[str, Any]:
    return {
        "version": 2,
        "kind": "plan",
        "sheet": {"width": reading.width, "height": reading.height},
        "toPicture": reading.to_picture,
        "paperFound": reading.paper_found,
        "segments": [list(s) for s in reading.segments],
        "marks": [list(m) for m in reading.marks],
        "warnings": reading.warnings,
        "model": None,
        "modelStatus": "off",
    }


def run_plan_job(
    job_id: str,
    store: JobStore,
    photos: PhotoSource,
    model: PlanModel | None = None,
    reader: Any = read_drawing,
) -> str:
    job = store.load(job_id)
    if job is None:
        log.warning("job_missing", extra={"job_id": job_id})
        return "missing"
    if job.status in TERMINAL:
        return job.status
    store.update(
        job_id, status="running", stage="drawing", progress=5, attempts=job.attempts + 1, error=None
    )
    try:
        photo_id = str(job.request["photoId"])
        info = store.photo_info([photo_id]).get(photo_id)
        if info is None:
            store.update(
                job_id, status="failed", stage="failed", error="The drawing no longer exists"
            )
            return "failed"
        picture = photos.open(info.storage_key)
        reading: DrawingReading = reader(picture)
        result = _result(reading)
        store.update(job_id, stage="lines", progress=50)
        if model is not None and job.request.get("useModel"):
            store.update(job_id, stage="model", progress=60)
            try:
                if reading.sheet is None:
                    raise ModelUnavailable("no-sheet")  # noqa: TRY301
                result["model"] = model.read(reading.sheet)
                result["modelStatus"] = "used"
                result["modelName"] = model.name
            except ModelUnavailable as exc:
                result["modelStatus"] = exc.code
            except Exception:
                log.exception("plan_model_failed", extra={"job_id": job_id})
                result["modelStatus"] = "error"
    except TransientError:
        raise
    except Exception:
        log.exception("plan_reading_failed", extra={"job_id": job_id})
        store.update(job_id, status="failed", stage="failed", error="Reading the drawing failed")
        return "failed"
    store.update(job_id, status="succeeded", stage="done", progress=100, result=result)
    return "succeeded"
