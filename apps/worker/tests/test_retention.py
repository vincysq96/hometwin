"""Retention sweep logic (fakes) and its schedule."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, datetime, timedelta

from pydantic import SecretStr

from hometwin_worker.app import WorkerSettings, create_celery
from hometwin_worker.retention import ExpiredPhoto, purge_expired_photos

NOW = datetime(2026, 6, 1, tzinfo=UTC)


class Index:
    def __init__(self, ages_days: list[int]) -> None:
        self.rows = {f"p{i}": NOW - timedelta(days=a) for i, a in enumerate(ages_days)}
        self.calls: list[str] = []

    def expired(self, before: datetime, limit: int) -> Sequence[ExpiredPhoto]:
        hits = sorted(k for k, at in self.rows.items() if at < before)[:limit]
        return [ExpiredPhoto(k, f"photos/{k}.jpg") for k in hits]

    def delete(self, photo_ids: Sequence[str]) -> None:
        self.calls.append("rows")
        for k in photo_ids:
            self.rows.pop(k)


class Objects:
    def __init__(self, index: Index) -> None:
        self.deleted: list[str] = []
        self.index = index

    def delete(self, keys: Sequence[str]) -> None:
        self.index.calls.append("objects")
        self.deleted.extend(keys)


def test_purges_only_expired_photos_in_batches_objects_first() -> None:
    index = Index([400, 200, 100, 10, 1])
    objects = Objects(index)
    assert purge_expired_photos(index, objects, NOW, days=90, batch=2) == 3
    assert sorted(index.rows) == ["p3", "p4"]
    assert sorted(objects.deleted) == ["photos/p0.jpg", "photos/p1.jpg", "photos/p2.jpg"]
    assert index.calls == ["objects", "rows", "objects", "rows"]


def test_zero_days_keeps_everything() -> None:
    index = Index([4000])
    assert purge_expired_photos(index, Objects(index), NOW, days=0) == 0
    assert list(index.rows) == ["p0"]


def test_beat_schedule_only_when_retention_is_enabled() -> None:
    off = create_celery(WorkerSettings(redis_url=SecretStr("memory://")))
    assert off.conf.beat_schedule == {}
    on = create_celery(WorkerSettings(redis_url=SecretStr("memory://"), photo_retention_days=90))
    assert on.conf.beat_schedule["purge-expired-photos"]["task"] == "hometwin.purge_photos"
    assert on.conf.hometwin_photo_retention_days == 90
