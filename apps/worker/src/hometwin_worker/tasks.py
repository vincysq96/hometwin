"""Task definitions. Pipeline stages (photo ingestion, layout, furniture) arrive in M2-M3."""

from __future__ import annotations

import structlog

from .app import celery_app

log = structlog.get_logger("hometwin.worker")


@celery_app.task(name="hometwin.ping", acks_late=True)
def ping(payload: str = "pong") -> str:
    """Round-trip probe used by health checks and the compose smoke test."""
    log.info("ping", payload_length=len(payload))
    return payload
