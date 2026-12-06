"""Reading floor-plan drawings (M8): classic pipeline, job, optional vision model."""

from __future__ import annotations

import importlib.util
import json
import random
import sys
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import anthropic
import httpx2
import numpy as np
import pytest
from PIL import Image, ImageDraw

from hometwin_worker.plan import drawing, vision
from hometwin_worker.plan.job import ModelUnavailable, run_plan_job
from hometwin_worker.reconstruction.job import JobRecord, PhotoInfo, TransientError

# Loaded by path under its own name: the photo dataset also has a `generate` module.
_SPEC = importlib.util.spec_from_file_location(
    "sketch_generate", Path(__file__).resolve().parents[1] / "datasets" / "sketches" / "generate.py"
)
assert _SPEC is not None
assert _SPEC.loader is not None
sketches = importlib.util.module_from_spec(_SPEC)
sys.modules["sketch_generate"] = sketches
_SPEC.loader.exec_module(sketches)


def _near(
    seg: tuple[float, float, float, float],
    a: tuple[float, float],
    b: tuple[float, float],
    tol: float,
) -> bool:
    """The piece lies on the wall a-b (both ends within tol of the line, inside its extent)."""
    p = np.array(a)
    q = np.array(b)
    d = q - p
    length = float(np.linalg.norm(d))
    for x, y in ((seg[0], seg[1]), (seg[2], seg[3])):
        v = np.array([x, y]) - p
        t = float(v @ d) / (length * length)
        off = abs(float(d[0] * v[1] - d[1] * v[0])) / length
        if off > tol or t < -0.05 or t > 1.05:
            return False
    return True


def test_clean_sketch_strokes_become_pieces_on_every_wall() -> None:
    img, truth = sketches.draw_sketch(random.Random(5), photo=False)
    r = drawing.read_drawing(img)
    assert not r.paper_found
    assert r.width == img.width
    ox, oz = truth.origin_px
    ppm = truth.px_per_m
    walls = set()
    for room in truth.rooms:
        pts = [(ox + x * ppm, oz + z * ppm) for x, z in room["outline"]]  # type: ignore[union-attr]
        for i in range(4):
            walls.add((pts[i], pts[(i + 1) % 4]))
    covered = sum(any(_near(s, a, b, 12) for s in r.segments) for a, b in walls)
    assert covered == len(walls)
    # Names are set aside as marks, not read as walls.
    assert len(r.marks) >= len(truth.rooms)
    assert np.allclose(r.to_picture, np.eye(3))


def test_photographed_sheet_is_found_and_flattened() -> None:
    img, truth = sketches.draw_sketch(random.Random(8), photo=True)
    assert truth.photo
    r = drawing.read_drawing(img)
    assert r.paper_found
    # Roughly the 1400 x 1000 sheet, back in proportion.
    assert 1.25 < r.width / r.height < 1.55
    assert len(r.segments) >= 4
    # The sheet's corners map inside the photo.
    h = np.array(r.to_picture)
    for x, y in ((0, 0), (r.width, 0), (r.width, r.height), (0, r.height)):
        px, py, pw = h @ np.array([x, y, 1.0])
        assert 0 <= px / pw <= img.width
        assert 0 <= py / pw <= img.height


def test_blank_page_reads_nothing_and_says_so() -> None:
    r = drawing.read_drawing(Image.new("RGB", (900, 700), "white"))
    assert r.segments == []
    assert r.warnings == ["few-lines"]


def test_thinning_keeps_one_pixel_lines() -> None:
    m = np.zeros((40, 80), np.uint8)
    m[15:24, 5:75] = 255
    t = drawing.thin(m)
    rows = np.unique(np.nonzero(t)[0])
    assert len(rows) <= 2
    assert t[:, 20].sum() // 255 == 1


def test_off_axis_short_pieces_are_dropped() -> None:
    img = Image.new("L", (800, 600), 250)
    g = ImageDraw.Draw(img)
    g.rectangle((100, 100, 700, 500), outline=20, width=3)
    g.arc((300, 300, 420, 420), 180, 270, fill=20, width=2)  # a door swing
    segs = drawing.straight_pieces(
        drawing.thin(drawing.split_marks(drawing.ink_mask(np.asarray(img)))[0])
    )
    diag = float(np.hypot(800, 600))
    for s in segs:
        a = abs(drawing._angle(s)) % 90
        # Short pieces of the swing that survive are near an axis; the editor drops them as loose.
        if np.hypot(s[2] - s[0], s[3] - s[1]) < drawing.SHORT_OFF_AXIS * diag:
            assert min(a, 90 - a) <= drawing.AXIS_TOL_DEG
    assert drawing.dominant_angle([]) == 0.0


# ── job ──────────────────────────────────────────────────────────────────────────────────────


class Store:
    def __init__(self, status: str = "queued", photo: bool = True, use_model: bool = True) -> None:
        self.job: dict[str, Any] = {
            "status": status,
            "request": {"kind": "plan", "photoId": "p1", "useModel": use_model},
            "attempts": 0,
        }
        self.has_photo = photo

    def load(self, job_id: str) -> JobRecord | None:
        return JobRecord(job_id, self.job["status"], self.job["request"], self.job["attempts"])

    def update(self, job_id: str, **fields: Any) -> None:
        self.job.update(fields)

    def photo_info(self, photo_ids: list[str]) -> dict[str, PhotoInfo]:
        return {"p1": PhotoInfo("k1", None)} if self.has_photo else {}


class Photos:
    def __init__(self, fail: Exception | None = None) -> None:
        self.fail = fail

    def open(self, storage_key: str) -> Image.Image:
        if self.fail:
            raise self.fail
        img, _ = sketches.draw_sketch(random.Random(3), photo=False)
        return img


class Model:
    name = "fake"

    def __init__(self, fail: Exception | None = None) -> None:
        self.fail = fail
        self.calls = 0

    def read(self, sheet: Image.Image) -> dict[str, Any]:
        self.calls += 1
        if self.fail:
            raise self.fail
        return {"rooms": [], "dimensions": [], "openings": []}


def test_job_reads_the_drawing_and_asks_the_model() -> None:
    store, model = Store(), Model()
    assert run_plan_job("j", store, Photos(), model) == "succeeded"
    res = store.job["result"]
    assert res["kind"] == "plan"
    assert res["modelStatus"] == "used"
    assert res["modelName"] == "fake"
    assert len(res["segments"]) > 4
    json.dumps(res)  # stored as JSONB
    assert store.job["progress"] == 100


@pytest.mark.parametrize(
    ("model", "use", "status", "calls"),
    [
        (None, True, "off", 0),
        (Model(), False, "off", 0),
        (Model(ModelUnavailable("refused")), True, "refused", 1),
        (Model(RuntimeError("boom")), True, "error", 1),
    ],
)
def test_model_problems_never_fail_the_job(
    model: Model | None, use: bool, status: str, calls: int
) -> None:
    store = Store(use_model=use)
    assert run_plan_job("j", store, Photos(), model) == "succeeded"
    assert store.job["result"]["modelStatus"] == status
    assert (model.calls if model else 0) == calls


def test_job_edge_cases() -> None:
    assert run_plan_job("j", Store(status="succeeded"), Photos()) == "succeeded"
    missing = Store(photo=False)
    assert run_plan_job("j", missing, Photos()) == "failed"
    assert missing.job["error"] == "The drawing no longer exists"
    broken = Store()
    assert run_plan_job("j", broken, Photos(), reader=lambda _: 1 / 0) == "failed"
    with pytest.raises(TransientError):
        run_plan_job("j", Store(), Photos(TransientError("s3")))


# ── vision model ─────────────────────────────────────────────────────────────────────────────


def test_resized_size_matches_the_api_rules() -> None:
    # Examples from the vision-coordinates guide (standard tier).
    assert vision.resized_size(1920, 1080, 1568, 1568) == (1456, 819)
    assert vision.resized_size(1075, 1520, 1568, 1568) == (924, 1307)
    assert vision.resized_size(800, 600, vision.MAX_EDGE, vision.MAX_VISUAL_TOKENS) == (800, 600)


class FakeMessages:
    def __init__(self, response: Any = None, error: Exception | None = None) -> None:
        self.response = response
        self.error = error
        self.kwargs: dict[str, Any] = {}

    def create(self, **kwargs: Any) -> Any:
        self.kwargs = kwargs
        if self.error:
            raise self.error
        return self.response


def _client(messages: FakeMessages) -> Any:
    return SimpleNamespace(beta=SimpleNamespace(messages=messages))


def _answer(payload: object, stop: str = "end_turn") -> Any:
    return SimpleNamespace(
        stop_reason=stop, content=[SimpleNamespace(type="text", text=json.dumps(payload))]
    )


READING = {
    "rooms": [
        {
            "name": " Cucina ",
            "corners": [{"x": 10, "y": 10}, {"x": 110, "y": 10}, {"x": 110, "y": 60}],
        },
        {"name": "", "corners": [{"x": 0, "y": 0}, {"x": 1, "y": 1}]},  # not a room
    ],
    "dimensions": [
        {"text": "4,20", "metres": 4.2, "start": {"x": 10, "y": 0}, "end": {"x": 110, "y": 0}},
        {"text": "0", "metres": 0, "start": {"x": 0, "y": 0}, "end": {"x": 1, "y": 0}},
    ],
    "openings": [{"kind": "door", "at": {"x": 60, "y": 60}}],
}


def test_model_reading_is_scaled_back_to_the_sheet() -> None:
    messages = FakeMessages(_answer(READING))
    model = vision.AnthropicPlanModel(client=_client(messages), model="claude-opus-5-5")
    sheet = Image.new("RGB", (5152, 2576), "white")  # sent at half size (edge limit)
    out = model.read(sheet)
    assert out["rooms"] == [
        {
            "name": "Cucina",
            "outline": [{"x": 20.0, "z": 20.0}, {"x": 220.0, "z": 20.0}, {"x": 220.0, "z": 120.0}],
        }
    ]
    assert out["dimensions"] == [
        {"metres": 4.2, "a": {"x": 20.0, "z": 0.0}, "b": {"x": 220.0, "z": 0.0}}
    ]
    assert out["openings"] == [{"kind": "door", "at": {"x": 120.0, "z": 120.0}}]
    sent = messages.kwargs
    assert sent["model"] == "claude-opus-5-5"
    assert sent["fallbacks"] == "default"
    assert sent["output_config"]["format"]["type"] == "json_schema"
    image = sent["messages"][0]["content"][0]
    assert image["type"] == "image"
    assert image["source"]["media_type"] == "image/png"


def _status_error(cls: type[anthropic.APIStatusError], code: int) -> anthropic.APIStatusError:
    req = httpx2.Request("POST", "https://api.anthropic.com/v1/messages")
    return cls("x", response=httpx2.Response(code, request=req), body=None)


@pytest.mark.parametrize(
    ("messages", "code"),
    [
        (FakeMessages(_answer(READING, stop="refusal")), "refused"),
        (FakeMessages(_answer(READING, stop="max_tokens")), "too-long"),
        (
            FakeMessages(
                SimpleNamespace(
                    stop_reason="end_turn", content=[SimpleNamespace(type="text", text="no")]
                )
            ),
            "invalid-answer",
        ),
        (FakeMessages(_answer({"rooms": "x"})), "invalid-answer"),
        (FakeMessages(error=_status_error(anthropic.AuthenticationError, 401)), "not-configured"),
        (FakeMessages(error=_status_error(anthropic.RateLimitError, 429)), "busy"),
        (FakeMessages(error=_status_error(anthropic.InternalServerError, 500)), "error"),
        (
            FakeMessages(
                error=anthropic.APIConnectionError(request=httpx2.Request("POST", "https://x"))
            ),
            "unreachable",
        ),
    ],
)
def test_model_failures_have_stable_codes(messages: FakeMessages, code: str) -> None:
    model = vision.AnthropicPlanModel(client=_client(messages))
    with pytest.raises(ModelUnavailable) as exc:
        model.read(Image.new("RGB", (300, 200), "white"))
    assert exc.value.code == code


def test_model_is_off_unless_configured(monkeypatch: pytest.MonkeyPatch) -> None:
    assert vision.model_from_env({}) is None
    assert vision.model_from_env({"HOMETWIN_PLAN_MODEL": "off"}) is None
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-not-a-real-key")
    m = vision.model_from_env(
        {"HOMETWIN_PLAN_MODEL": "anthropic", "HOMETWIN_PLAN_MODEL_ID": "claude-sonnet-5-5"}
    )
    assert m is not None
    assert m.name == "claude-sonnet-5-5"
    blank = vision.model_from_env(
        {"HOMETWIN_PLAN_MODEL": "anthropic", "HOMETWIN_PLAN_MODEL_ID": ""}
    )
    assert blank is not None
    assert blank.name == vision.DEFAULT_MODEL
