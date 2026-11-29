"""RFC 9457 Problem Details: one representation for every error the API returns."""

from __future__ import annotations

from typing import Any

import structlog
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from starlette.exceptions import HTTPException as StarletteHTTPException

from hometwin_api.domain.errors import (
    ConflictError,
    DomainError,
    InvalidInputError,
    NotFoundError,
    VersionConflictError,
)
from hometwin_api.infrastructure.observability import correlation_id

PROBLEM_JSON = "application/problem+json"
log = structlog.get_logger("hometwin.api.errors")


class Problem(BaseModel):
    """RFC 9457 problem document (also used to document error responses in OpenAPI)."""

    type: str = Field(examples=["urn:hometwin:problem:not-found"])
    title: str
    status: int
    detail: str | None = None
    instance: str | None = None
    correlation_id: str | None = Field(default=None, alias="correlationId")
    errors: list[dict[str, Any]] | None = None

    model_config = {"populate_by_name": True}


class ApiProblem(Exception):
    """Raise from the HTTP layer for protocol-level errors (auth, CSRF, preconditions)."""

    def __init__(
        self,
        status: int,
        code: str,
        title: str,
        detail: str | None = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(title)
        self.status, self.code, self.title, self.detail = status, code, title, detail
        self.headers = headers or {}


def problem_response(
    request: Request,
    status: int,
    code: str,
    title: str,
    detail: str | None = None,
    *,
    headers: dict[str, str] | None = None,
    errors: list[dict[str, Any]] | None = None,
) -> JSONResponse:
    body = Problem(
        type=f"urn:hometwin:problem:{code}",
        title=title,
        status=status,
        detail=detail,
        instance=request.url.path,
        correlationId=correlation_id.get(),
        errors=errors,
    )
    return JSONResponse(
        body.model_dump(by_alias=True, exclude_none=True),
        status_code=status,
        media_type=PROBLEM_JSON,
        headers=headers,
    )


_DOMAIN_STATUS: dict[type[DomainError], tuple[int, str]] = {
    NotFoundError: (404, "Not Found"),
    VersionConflictError: (412, "Precondition Failed"),
    InvalidInputError: (422, "Unprocessable Content"),
    ConflictError: (409, "Conflict"),
}


def install_problem_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiProblem)
    async def _api_problem(request: Request, exc: ApiProblem) -> JSONResponse:
        return problem_response(
            request, exc.status, exc.code, exc.title, exc.detail, headers=exc.headers
        )

    @app.exception_handler(DomainError)
    async def _domain(request: Request, exc: DomainError) -> JSONResponse:
        status, title = _DOMAIN_STATUS.get(type(exc), (400, "Bad Request"))
        headers = None
        if isinstance(exc, VersionConflictError):
            headers = {"ETag": f'"{exc.current_version}"'}
        errors = exc.issues if isinstance(exc, InvalidInputError) and exc.issues else None
        return problem_response(
            request, status, exc.code, title, exc.detail, headers=headers, errors=errors
        )

    @app.exception_handler(RequestValidationError)
    async def _validation(request: Request, exc: RequestValidationError) -> JSONResponse:
        errors = [
            {"loc": list(e.get("loc", ())), "msg": e.get("msg"), "type": e.get("type")}
            for e in exc.errors()
        ]
        return problem_response(
            request,
            422,
            "validation-error",
            "Unprocessable Content",
            "Request validation failed",
            errors=errors,
        )

    @app.exception_handler(StarletteHTTPException)
    async def _http(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        code = {404: "not-found", 405: "method-not-allowed"}.get(exc.status_code, "http-error")
        return problem_response(
            request, exc.status_code, code, str(exc.detail), headers=getattr(exc, "headers", None)
        )

    @app.exception_handler(Exception)
    async def _unhandled(request: Request, exc: Exception) -> JSONResponse:
        # Logged with stack trace and correlation id; the client gets no internals.
        log.exception("unhandled_error", path=request.url.path, error_type=type(exc).__name__)
        return problem_response(request, 500, "internal-error", "Internal Server Error")
