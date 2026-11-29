"""Homes and their geometry. Thin adapter: parse HTTP, call a use case, render the result."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Body, Response, status
from pydantic import BaseModel, ConfigDict, Field

from hometwin_api.application import photos as photo_cases
from hometwin_api.application import use_cases
from hometwin_api.domain.model import HOME_NAME_MAX, Home

from ..deps import ActorDep, ContainerDep, UowDep
from ..etag import ERRORS, WRITE_ERRORS, IfMatch, etag, parse_if_match

__all__ = ["etag", "parse_if_match", "router"]

router = APIRouter(prefix="/api/v1/homes", tags=["homes"])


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


class GeometryOut(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    geometry: dict[str, Any] = Field(
        description="HomeGeometry document (packages/scene-schema, schema version 1)"
    )
    version: int
    repaired_variants: int = Field(default=0, alias="repairedVariants")


GeometryBody = Annotated[
    dict[str, Any],
    Body(description="HomeGeometry document; validated against the shared scene schema"),
]


@router.get("", response_model=list[HomeOut], responses=ERRORS)
async def list_homes(actor: ActorDep, uow: UowDep) -> list[HomeOut]:
    return [HomeOut.of(h) for h in await use_cases.list_homes(uow, actor.user_id)]


@router.post("", response_model=HomeOut, status_code=status.HTTP_201_CREATED, responses=ERRORS)
async def create_home(
    body: HomeIn, actor: ActorDep, uow: UowDep, container: ContainerDep, response: Response
) -> HomeOut:
    home = await use_cases.create_home(uow, container.clock, actor.user_id, body.name)
    response.headers["Location"] = f"/api/v1/homes/{home.id}"
    response.headers["ETag"] = etag(home.version)
    return HomeOut.of(home)


@router.get("/{home_id}", response_model=HomeOut, responses=ERRORS)
async def get_home(home_id: UUID, actor: ActorDep, uow: UowDep, response: Response) -> HomeOut:
    home = await use_cases.get_home(uow, actor.user_id, home_id)
    response.headers["ETag"] = etag(home.version)
    return HomeOut.of(home)


@router.patch("/{home_id}", response_model=HomeOut, responses=WRITE_ERRORS)
async def rename_home(
    home_id: UUID,
    body: HomeIn,
    actor: ActorDep,
    uow: UowDep,
    container: ContainerDep,
    response: Response,
    if_match: IfMatch = None,
) -> HomeOut:
    expected = parse_if_match(if_match)
    home = await use_cases.rename_home(
        uow, container.clock, actor.user_id, home_id, body.name, expected
    )
    response.headers["ETag"] = etag(home.version)
    return HomeOut.of(home)


@router.delete("/{home_id}", status_code=status.HTTP_204_NO_CONTENT, responses=ERRORS)
async def delete_home(
    home_id: UUID, actor: ActorDep, uow: UowDep, container: ContainerDep
) -> Response:
    """Deletes the home, its variants, photos and every stored object."""
    await photo_cases.delete_home_everywhere(uow, container.storage, actor.user_id, home_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{home_id}/geometry", response_model=GeometryOut, responses=ERRORS)
async def get_geometry(
    home_id: UUID, actor: ActorDep, uow: UowDep, response: Response
) -> GeometryOut:
    home = await use_cases.get_home(uow, actor.user_id, home_id)
    response.headers["ETag"] = etag(home.version)
    return GeometryOut(geometry=home.geometry, version=home.version)


@router.put("/{home_id}/geometry", response_model=GeometryOut, responses=WRITE_ERRORS)
async def save_geometry(
    home_id: UUID,
    document: GeometryBody,
    actor: ActorDep,
    uow: UowDep,
    container: ContainerDep,
    response: Response,
    if_match: IfMatch = None,
) -> GeometryOut:
    """Replace the geometry (the plan is the source of truth). Variants that referenced removed
    rooms/walls are repaired; the response says how many."""
    expected = parse_if_match(if_match)
    saved = await use_cases.save_geometry(
        uow, container.clock, actor.user_id, home_id, document, expected
    )
    response.headers["ETag"] = etag(saved.home.version)
    return GeometryOut(
        geometry=saved.home.geometry,
        version=saved.home.version,
        repaired_variants=saved.repaired_variants,
    )
