"""Task definitions."""

from __future__ import annotations

import os
from functools import cache
from typing import TYPE_CHECKING

import structlog

from .app import celery_app
from .reconstruction.adapters import S3PhotoSource, SqlJobStore
from .reconstruction.furniture import Detection
from .reconstruction.job import DepthEstimator, TransientError, run_job

if TYPE_CHECKING:
    from PIL import Image

    from .plan.job import PlanModel
    from .reconstruction.furniture import Detector

log = structlog.get_logger("hometwin.worker")


@celery_app.task(name="hometwin.ping", acks_late=True)
def ping(payload: str = "pong") -> str:
    """Round-trip probe used by health checks and the compose smoke test."""
    log.info("ping", payload_length=len(payload))
    return payload


class LazyDetector:
    """Loads the furniture model (~200 MB) on the first job that asks for furniture."""

    def __init__(self) -> None:
        self._detector: Detector | None = None

    def detect(self, img: Image.Image) -> list[Detection]:
        if self._detector is None:
            from .reconstruction.furniture import default_detector

            self._detector = default_detector()
        return self._detector.detect(img)


@cache
def _detector() -> LazyDetector:
    return LazyDetector()


@cache
def _adapters() -> tuple[SqlJobStore, S3PhotoSource, DepthEstimator]:
    from .reconstruction.depth import default_model

    env = os.environ
    store = SqlJobStore.from_url(env["HOMETWIN_DATABASE_URL"])
    source = S3PhotoSource(
        env["HOMETWIN_S3_ENDPOINT_URL"],
        env.get("HOMETWIN_S3_BUCKET", "hometwin"),
        env["HOMETWIN_S3_ACCESS_KEY_ID"],
        env["HOMETWIN_S3_SECRET_ACCESS_KEY"],
        env.get("HOMETWIN_S3_REGION", "us-east-1"),
    )
    return store, source, DepthEstimator(default_model())


@cache
def _plan_model() -> PlanModel | None:
    """The optional vision model for drawings (off unless HOMETWIN_PLAN_MODEL=anthropic)."""
    from .plan.vision import model_from_env

    return model_from_env(dict(os.environ))


@celery_app.task(name="hometwin.purge_photos", acks_late=True)
def purge_photos() -> int:
    """Retention sweep (scheduled by beat when HOMETWIN_PHOTO_RETENTION_DAYS > 0)."""
    from datetime import UTC, datetime

    from .reconstruction.adapters import SqlPhotoIndex
    from .retention import purge_expired_photos

    store, source, _ = _adapters()
    days = int(celery_app.conf.get("hometwin_photo_retention_days", 0))
    n = purge_expired_photos(SqlPhotoIndex(store.engine), source, datetime.now(UTC), days)
    log.info("retention_sweep", deleted=n, retention_days=days)
    return n


@celery_app.task(
    name="hometwin.reconstruct",
    acks_late=True,
    autoretry_for=(TransientError,),
    retry_backoff=True,
    retry_backoff_max=120,
    max_retries=4,
)
def reconstruct(job_id: str) -> str:
    """Run stages 3-4 for a job created by the API (idempotent, see run_job); a job whose request
    has `kind: "plan"` reads a floor-plan drawing instead (M8)."""
    store, source, estimator = _adapters()
    job = store.load(job_id)
    if job is not None and job.request.get("kind") == "plan":
        from .plan.job import run_plan_job

        status = run_plan_job(job_id, store, source, _plan_model())
        log.info("plan_reading_finished", job_id=job_id, status=status)
        return status
    status = run_job(job_id, store, source, estimator, _detector())
    log.info("reconstruction_finished", job_id=job_id, status=status)
    return status
