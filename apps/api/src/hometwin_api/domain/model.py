"""Core entities. Pure Python: no framework, ORM or I/O imports allowed in this package.

Scene documents (geometry, variant layout) are carried as JSON-compatible dicts that have already
been validated against the shared scene schema by the application layer.
"""

from __future__ import annotations

import unicodedata
from dataclasses import dataclass, replace
from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from hometwin_scene_schema.migrations import CURRENT_SCHEMA_VERSION

from .errors import InvalidInputError

NAME_MAX = 120
HOME_NAME_MAX = NAME_MAX

JsonDoc = dict[str, Any]


def normalise_name(raw: str, what: str = "Name") -> str:
    """Trim, NFC-normalise and validate a user-visible name."""
    name = unicodedata.normalize("NFC", raw).strip()
    if not name:
        raise InvalidInputError(f"{what} must not be empty")
    if len(name) > NAME_MAX:
        raise InvalidInputError(f"{what} must be at most {NAME_MAX} characters")
    if any(unicodedata.category(ch) in {"Cc", "Cf"} for ch in name):
        raise InvalidInputError(f"{what} must not contain control characters")
    return name


def normalise_home_name(raw: str) -> str:
    return normalise_name(raw, "Home name")


def empty_geometry() -> JsonDoc:
    return {
        "schemaVersion": CURRENT_SCHEMA_VERSION,
        "floors": [
            {
                "id": "floor-0",
                "name": "Ground floor",
                "level": 0,
                "elevation": 0,
                "rooms": [],
                "walls": [],
                "openings": [],
            }
        ],
    }


def empty_layout() -> JsonDoc:
    return {"schemaVersion": CURRENT_SCHEMA_VERSION, "furniture": [], "materials": []}


@dataclass(frozen=True, slots=True)
class User:
    """A local account linked to an external identity (issuer + subject). No profile PII stored."""

    id: UUID
    issuer: str
    subject: str
    created_at: datetime


@dataclass(frozen=True, slots=True)
class Home:
    """A home. `version` guards both its name and its geometry (optimistic concurrency)."""

    id: UUID
    owner_id: UUID
    name: str
    version: int
    created_at: datetime
    updated_at: datetime
    geometry: JsonDoc

    def renamed(self, name: str, now: datetime) -> Home:
        return replace(
            self, name=normalise_home_name(name), version=self.version + 1, updated_at=now
        )

    def with_geometry(self, geometry: JsonDoc, now: datetime) -> Home:
        return replace(self, geometry=geometry, version=self.version + 1, updated_at=now)


@dataclass(frozen=True, slots=True)
class Variant:
    """A furnished version of a home: layout (furniture, materials, style) over shared geometry."""

    id: UUID
    home_id: UUID
    name: str
    layout: JsonDoc
    version: int
    created_at: datetime
    updated_at: datetime

    def updated(
        self, now: datetime, *, name: str | None = None, layout: JsonDoc | None = None
    ) -> Variant:
        return replace(
            self,
            name=normalise_name(name, "Variant name") if name is not None else self.name,
            layout=layout if layout is not None else self.layout,
            version=self.version + 1,
            updated_at=now,
        )


MAX_PHOTOS_PER_HOME = 60


@dataclass(frozen=True, slots=True)
class Photo:
    """A stored, re-encoded photo of a home. Only derived data is kept (no EXIF, no original)."""

    id: UUID
    home_id: UUID
    storage_key: str
    width: int
    height: int
    size_bytes: int
    focal_35mm: float | None
    quality: JsonDoc
    room_id: str | None
    created_at: datetime


JobStatus = Literal["queued", "running", "succeeded", "failed"]
TERMINAL_STATUSES: frozenset[str] = frozenset({"succeeded", "failed"})


@dataclass(frozen=True, slots=True)
class ReconstructionJob:
    """Asynchronous photo + text → room proposal job (state machine owned by the worker)."""

    id: UUID
    home_id: UUID
    status: JobStatus
    stage: str
    progress: int
    request: JsonDoc
    result: JsonDoc | None
    error: str | None
    attempts: int
    created_at: datetime
    updated_at: datetime
