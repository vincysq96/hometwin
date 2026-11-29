"""Domain errors. Mapped to RFC 9457 Problem Details by the HTTP layer; never raised by it."""

from __future__ import annotations

from typing import Any


class DomainError(Exception):
    """Base class for expected, user-facing failures."""

    code: str = "domain-error"

    def __init__(self, detail: str) -> None:
        super().__init__(detail)
        self.detail = detail


class NotFoundError(DomainError):
    """The resource does not exist *or the actor may not see it* (no existence oracle / IDOR)."""

    code = "not-found"


class VersionConflictError(DomainError):
    """Optimistic concurrency check failed: the resource changed since the client read it."""

    code = "version-conflict"

    def __init__(self, detail: str, current_version: int) -> None:
        super().__init__(detail)
        self.current_version = current_version


class InvalidInputError(DomainError):
    """Input is well-formed but violates a domain rule."""

    code = "invalid-input"

    def __init__(self, detail: str, issues: list[dict[str, Any]] | None = None) -> None:
        super().__init__(detail)
        self.issues = issues or []


class ConflictError(DomainError):
    """The request conflicts with the current state (e.g. deleting the last variant)."""

    code = "conflict"
