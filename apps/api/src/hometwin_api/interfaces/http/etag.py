"""Strong ETags over integer versions, and If-Match parsing (RFC 9110)."""

from __future__ import annotations

from typing import Annotated

from fastapi import Header

from .problems import ApiProblem, Problem


def etag(version: int) -> str:
    return f'"{version}"'


def parse_if_match(value: str | None) -> int:
    if value is None:
        raise ApiProblem(
            428,
            "precondition-required",
            "Precondition Required",
            "Send If-Match with the ETag you read",
        )
    raw = value.strip().removeprefix("W/")
    if len(raw) >= 2 and raw[0] == raw[-1] == '"' and raw[1:-1].isdigit():
        return int(raw[1:-1])
    raise ApiProblem(400, "bad-if-match", "Bad Request", "If-Match must be a single ETag")


IfMatch = Annotated[str | None, Header(alias="If-Match")]

ERRORS: dict[int | str, dict[str, object]] = {
    401: {"model": Problem},
    403: {"model": Problem},
    404: {"model": Problem},
    422: {"model": Problem},
}
WRITE_ERRORS: dict[int | str, dict[str, object]] = {
    **ERRORS,
    409: {"model": Problem},
    412: {"model": Problem},
    428: {"model": Problem},
}
