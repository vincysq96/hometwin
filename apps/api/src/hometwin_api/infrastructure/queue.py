"""Enqueue jobs on the Celery broker by task *name* (the API never imports worker code)."""

from __future__ import annotations

from functools import cached_property
from uuid import UUID

from celery import Celery

RECONSTRUCT_TASK = "hometwin.reconstruct"


class CeleryJobQueue:
    def __init__(self, broker_url: str) -> None:
        self._broker_url = broker_url

    @cached_property
    def _app(self) -> Celery:
        app = Celery("hometwin-api-producer", broker=self._broker_url)
        app.conf.update(task_serializer="json", accept_content=["json"], task_ignore_result=True)
        return app

    def enqueue_reconstruction(self, job_id: UUID) -> None:
        self._app.send_task(RECONSTRUCT_TASK, args=[str(job_id)], queue="hometwin.default")
