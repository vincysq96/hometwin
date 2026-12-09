"""Optional vision-language model reading a floor-plan drawing (M8, ADR 0020).

Off by default. The administrator enables it with `HOMETWIN_PLAN_MODEL=anthropic` and an
Anthropic credential in the worker's environment (`ANTHROPIC_API_KEY`); the web tells the user
before the drawing is sent. Only the flattened sheet (no photo metadata, no account data) leaves
the server.

The model returns, as JSON constrained by a schema: rooms (name and corner points), measurements
written on the drawing (value and the two points they span) and doors, windows and passages.
Coordinates are pixels of the image the model sees; we send the sheet already at the size the
model works at, so no coordinate is ever rescaled by the API, then scale them back to the sheet.
"""

from __future__ import annotations

import base64
import io
import json
import math
from typing import Any, Literal

import anthropic
from PIL import Image
from pydantic import BaseModel, Field, ValidationError

from .job import ModelUnavailable

DEFAULT_MODEL = "claude-opus-5-5"
# High-resolution vision tier (Claude 4.7 and later): limits of the image the model processes.
MAX_EDGE = 2576
MAX_VISUAL_TOKENS = 4784

PROMPT = """You are reading a floor plan of one floor of a home. It may be a rough hand sketch \
photographed on paper, a drawing made with a mouse, or a printed plan from an agency.

Report what is drawn, in pixel coordinates of this image (origin top left, x to the right, y \
down):
- rooms: every enclosed room, with its name as written (keep the language; empty if none is \
written) and its corners in order around the room. Follow the walls even if a stroke is \
wobbly, a corner is not closed or a door leaves a gap. Do not invent rooms that are not drawn.
- dimensions: every length written on the drawing (for example "4,20", "3.5 m", "420"), its \
value in metres, and the two points of the wall or room side it measures.
- openings: doors (a gap in a wall, a swing arc or a door symbol), windows (marked on an \
outside wall) and open passages, each at the point where it is in the wall.
If something is unclear, leave it out rather than guess."""


class _Point(BaseModel):
    x: float
    y: float


class _Room(BaseModel):
    name: str = Field(max_length=120)
    corners: list[_Point]


class _Dimension(BaseModel):
    text: str = Field(max_length=40)
    metres: float
    start: _Point
    end: _Point


class _Opening(BaseModel):
    kind: Literal["door", "window", "passage"]
    at: _Point


class _Reading(BaseModel):
    rooms: list[_Room]
    dimensions: list[_Dimension]
    openings: list[_Opening]


def _schema() -> dict[str, Any]:
    point = {
        "type": "object",
        "properties": {"x": {"type": "number"}, "y": {"type": "number"}},
        "required": ["x", "y"],
        "additionalProperties": False,
    }
    return {
        "type": "object",
        "properties": {
            "rooms": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "name": {"type": "string"},
                        "corners": {"type": "array", "items": point},
                    },
                    "required": ["name", "corners"],
                    "additionalProperties": False,
                },
            },
            "dimensions": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "text": {"type": "string"},
                        "metres": {"type": "number"},
                        "start": point,
                        "end": point,
                    },
                    "required": ["text", "metres", "start", "end"],
                    "additionalProperties": False,
                },
            },
            "openings": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "kind": {"type": "string", "enum": ["door", "window", "passage"]},
                        "at": point,
                    },
                    "required": ["kind", "at"],
                    "additionalProperties": False,
                },
            },
        },
        "required": ["rooms", "dimensions", "openings"],
        "additionalProperties": False,
    }


def resized_size(width: int, height: int, max_edge: int, max_tokens: int) -> tuple[int, int]:
    """The size the API would resize an image to (from the vision-coordinates guide)."""

    def fits(w: int, h: int) -> bool:
        return (
            math.ceil(w / 28) * 28 <= max_edge
            and math.ceil(h / 28) * 28 <= max_edge
            and math.ceil(w / 28) * math.ceil(h / 28) <= max_tokens
        )

    if fits(width, height):
        return width, height
    if height > width:
        h, w = resized_size(height, width, max_edge, max_tokens)
        return w, h
    aspect = width / height
    lo, hi = 1, width
    while lo + 1 < hi:
        mid = (lo + hi) // 2
        if fits(mid, max(round(mid / aspect), 1)):
            lo = mid
        else:
            hi = mid
    return lo, max(round(lo / aspect), 1)


def to_reading(parsed: _Reading, scale_x: float, scale_y: float) -> dict[str, Any]:
    """Model output (pixels of the image sent) → `ModelReading` in sheet pixels, cleaned."""

    def pt(p: _Point) -> dict[str, float]:
        return {"x": round(p.x * scale_x, 1), "z": round(p.y * scale_y, 1)}

    return {
        "rooms": [
            {
                **({"name": r.name.strip()} if r.name.strip() else {}),
                "outline": [pt(c) for c in r.corners],
            }
            for r in parsed.rooms
            if len(r.corners) >= 3
        ],
        "dimensions": [
            {"metres": round(d.metres, 3), "a": pt(d.start), "b": pt(d.end)}
            for d in parsed.dimensions
            if 0.3 <= d.metres <= 60
        ],
        "openings": [{"kind": o.kind, "at": pt(o.at)} for o in parsed.openings],
    }


class AnthropicPlanModel:
    """Claude reading the sheet; structured JSON output, server-side fallback on refusals."""

    def __init__(self, client: anthropic.Anthropic | None = None, model: str = DEFAULT_MODEL):
        self._client = client or anthropic.Anthropic(max_retries=2, timeout=120.0)
        self.name = model

    def read(self, sheet: Image.Image) -> dict[str, Any]:
        w, h = resized_size(sheet.width, sheet.height, MAX_EDGE, MAX_VISUAL_TOKENS)
        img = sheet.convert("RGB")
        if (w, h) != img.size:
            img = img.resize((w, h), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        img.save(buf, format="PNG", optimize=True)
        data = base64.standard_b64encode(buf.getvalue()).decode("ascii")
        try:
            response = self._client.beta.messages.create(
                model=self.name,
                max_tokens=16000,
                betas=["server-side-fallback-2026-07-01"],
                fallbacks="default",
                output_config={
                    "effort": "high",
                    "format": {"type": "json_schema", "schema": _schema()},
                },
                messages=[
                    {
                        "role": "user",
                        "content": [
                            {
                                "type": "image",
                                "source": {
                                    "type": "base64",
                                    "media_type": "image/png",
                                    "data": data,
                                },
                            },
                            {"type": "text", "text": PROMPT},
                        ],
                    }
                ],
            )
        except anthropic.AuthenticationError as exc:
            raise ModelUnavailable("not-configured") from exc
        except anthropic.RateLimitError as exc:
            raise ModelUnavailable("busy") from exc
        except anthropic.APIStatusError as exc:
            raise ModelUnavailable("error") from exc
        except anthropic.APIConnectionError as exc:
            raise ModelUnavailable("unreachable") from exc
        if response.stop_reason == "refusal":
            raise ModelUnavailable("refused")
        if response.stop_reason == "max_tokens":
            raise ModelUnavailable("too-long")
        text = "".join(b.text for b in response.content if b.type == "text")
        try:
            parsed = _Reading.model_validate(json.loads(text))
        except (json.JSONDecodeError, ValidationError) as exc:
            raise ModelUnavailable("invalid-answer") from exc
        return to_reading(parsed, sheet.width / w, sheet.height / h)


def model_from_env(env: dict[str, str]) -> AnthropicPlanModel | None:
    """The configured model, or None when the plugin is off (the default)."""
    if env.get("HOMETWIN_PLAN_MODEL", "off").strip().lower() != "anthropic":
        return None
    # Compose passes an unset variable as an empty string.
    return AnthropicPlanModel(model=env.get("HOMETWIN_PLAN_MODEL_ID", "").strip() or DEFAULT_MODEL)
