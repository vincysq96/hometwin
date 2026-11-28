"""Core entities. Pure Python: no framework, ORM or I/O imports allowed in this package."""

from __future__ import annotations

import unicodedata
from dataclasses import dataclass, replace
from datetime import datetime
from uuid import UUID

from .errors import InvalidInputError

HOME_NAME_MAX = 120


def normalise_home_name(raw: str) -> str:
    """Trim, NFC-normalise and validate a home name."""
    name = unicodedata.normalize("NFC", raw).strip()
    if not name:
        raise InvalidInputError("Home name must not be empty")
    if len(name) > HOME_NAME_MAX:
        raise InvalidInputError(f"Home name must be at most {HOME_NAME_MAX} characters")
    if any(unicodedata.category(ch) in {"Cc", "Cf"} for ch in name):
        raise InvalidInputError("Home name must not contain control characters")
    return name


@dataclass(frozen=True, slots=True)
class User:
    """A local account linked to an external identity (issuer + subject). No profile PII stored."""

    id: UUID
    issuer: str
    subject: str
    created_at: datetime


@dataclass(frozen=True, slots=True)
class Home:
    id: UUID
    owner_id: UUID
    name: str
    version: int
    created_at: datetime
    updated_at: datetime

    def renamed(self, name: str, now: datetime) -> Home:
        return replace(
            self, name=normalise_home_name(name), version=self.version + 1, updated_at=now
        )
