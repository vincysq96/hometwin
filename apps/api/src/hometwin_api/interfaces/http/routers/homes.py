"""Homes resource. Thin adapter: parse HTTP, call a use case, render the result."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Header, Response, status
from pydantic import BaseModel, ConfigDict, Field

from hometwin_api.application import use_cases
from hometwin_api.domain.model import HOME_NAME_MAX, Home

from ..deps import ActorDep, ContainerDep, UowDep
from ..problems import ApiProblem, Problem

router = APIRouter(prefix="/api/v1/homes", tags=["homes"])

_ERRORS: dict[int | str, dict[str, object]] = {
    401: {"model": Problem},
    403: {"model": Problem},
    404: {"model": Problem},
    422: {"model": Problem},
}


class HomeIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=HOME_NAME_MAX)


class HomeOut(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    id: UUID
    name: str
    version: int
    created_at: datetime = Field(alias="createdAt")
    updated_at: datetime = Field(alias="updatedAt")

    @classmethod
    def of(cls, home: Home) -> HomeOut:
        return cls(
            id=home.id,
            name=home.name,
            version=home.version,
            created_at=home.created_at,
            updated_at=home.updated_at,
        )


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
    raw = value.strip()
    raw = raw.removeprefix("W/")
    if len(raw) >= 2 and raw[0] == raw[-1] == '"' and raw[1:-1].isdigit():
        return int(raw[1:-1])
    raise ApiProblem(400, "bad-if-match", "Bad Request", "If-Match must be a single ETag")


@router.get("", response_model=list[HomeOut], responses=_ERRORS)
async def list_homes(actor: ActorDep, uow: UowDep) -> list[HomeOut]:
    return [HomeOut.of(h) for h in await use_cases.list_homes(uow, actor.user_id)]


@router.post("", response_model=HomeOut, status_code=status.HTTP_201_CREATED, responses=_ERRORS)
async def create_home(
    body: HomeIn, actor: ActorDep, uow: UowDep, container: ContainerDep, response: Response
) -> HomeOut:
    home = await use_cases.create_home(uow, container.clock, actor.user_id, body.name)
    response.headers["Location"] = f"/api/v1/homes/{home.id}"
    response.headers["ETag"] = etag(home.version)
    return HomeOut.of(home)


@router.get("/{home_id}", response_model=HomeOut, responses=_ERRORS)
async def get_home(home_id: UUID, actor: ActorDep, uow: UowDep, response: Response) -> HomeOut:
    home = await use_cases.get_home(uow, actor.user_id, home_id)
    response.headers["ETag"] = etag(home.version)
    return HomeOut.of(home)


@router.patch(
    "/{home_id}",
    response_model=HomeOut,
    responses={**_ERRORS, 412: {"model": Problem}, 428: {"model": Problem}},
)
async def rename_home(
    home_id: UUID,
    body: HomeIn,
    actor: ActorDep,
    uow: UowDep,
    container: ContainerDep,
    response: Response,
    if_match: Annotated[str | None, Header(alias="If-Match")] = None,
) -> HomeOut:
    expected = parse_if_match(if_match)
    home = await use_cases.rename_home(
        uow, container.clock, actor.user_id, home_id, body.name, expected
    )
    response.headers["ETag"] = etag(home.version)
    return HomeOut.of(home)


@router.delete("/{home_id}", status_code=status.HTTP_204_NO_CONTENT, responses=_ERRORS)
async def delete_home(home_id: UUID, actor: ActorDep, uow: UowDep) -> Response:
    await use_cases.delete_home(uow, actor.user_id, home_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
