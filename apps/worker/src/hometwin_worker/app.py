"""Celery application. See docs/adr/0005-background-jobs.md.

Job *state* (progress, result, errors) is persisted by the tasks in PostgreSQL
(`reconstruction_jobs`, introduced in M2); Celery is only the delivery mechanism, so results are
never read from a Celery result backend.
"""

from __future__ import annotations

from celery import Celery
from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class WorkerSettings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="HOMETWIN_", extra="ignore")

    redis_url: SecretStr
    # Hard limit after which the child process is killed; soft limit raises inside the task.
    task_time_limit_seconds: int = Field(default=900, ge=10)
    task_soft_time_limit_seconds: int = Field(default=840, ge=5)


def create_celery(settings: WorkerSettings) -> Celery:
    app = Celery(
        "hometwin", broker=settings.redis_url.get_secret_value(), include=["hometwin_worker.tasks"]
    )
    app.conf.update(
        # Security: JSON only, never pickle (no arbitrary code execution from the broker).
        task_serializer="json",
        accept_content=["json"],
        result_serializer="json",
        task_ignore_result=True,
        # Reliability: a task is acknowledged only after it finished; lost workers requeue it.
        task_acks_late=True,
        task_reject_on_worker_lost=True,
        worker_prefetch_multiplier=1,
        task_time_limit=settings.task_time_limit_seconds,
        task_soft_time_limit=settings.task_soft_time_limit_seconds,
        broker_connection_retry_on_startup=True,
        worker_hijack_root_logger=False,
        task_default_queue="hometwin.default",
        timezone="UTC",
        enable_utc=True,
    )
    return app


def _load() -> Celery:
    try:
        settings = WorkerSettings()  # from environment
    except Exception:  # noqa: BLE001 - allow importing tasks without env (tests, tooling)
        settings = WorkerSettings(redis_url=SecretStr("memory://"))
    return create_celery(settings)


celery_app = _load()
