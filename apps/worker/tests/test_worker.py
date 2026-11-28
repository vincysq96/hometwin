from pydantic import SecretStr

from hometwin_worker.app import WorkerSettings, create_celery
from hometwin_worker.tasks import ping


def test_security_and_reliability_config() -> None:
    app = create_celery(WorkerSettings(redis_url=SecretStr("redis://example:6379/0")))
    conf = app.conf
    assert conf.accept_content == ["json"]
    assert conf.task_serializer == "json"
    assert conf.task_acks_late is True
    assert conf.task_reject_on_worker_lost is True
    assert conf.worker_prefetch_multiplier == 1
    assert conf.task_time_limit == 900
    assert conf.task_soft_time_limit < conf.task_time_limit


def test_ping_task_runs() -> None:
    assert ping.apply(args=("hello",)).get() == "hello"
    assert ping.name == "hometwin.ping"
