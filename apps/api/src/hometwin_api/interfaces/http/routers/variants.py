"""Variants: furnished versions of a home sharing its geometry."""

from __future__ import annotations

from datetime import datetime
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Response, status
from pydantic import BaseModel, ConfigDict, Field, model_validator

from hometwin_api.application import use_cases
from hometwin_api.domain.model import NAME_MAX, Variant

from ..deps import ActorDep, ContainerDep, UowDep
from ..etag import ERRORS, WRITE_ERRORS, IfMatch, etag, parse_if_match

router = APIRouter(prefix="/api/v1", tags=["variants"])


class VariantSummary(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    id: UUID
    name: str
    version: int
    furniture_count: int = Field(alias="furnitureCount")
    updated_at: datetime = Field(alias="updatedAt")

    @classmethod
    def of(cls, v: Variant) -> VariantSummary:
        return cls(
            id=v.id,
            name=v.name,
            version=v.version,
            furniture_count=len(v.layout.get("furniture", [])),
            updated_at=v.updated_at,
        )


class VariantOut(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    id: UUID
    home_id: UUID = Field(alias="homeId")
    name: str
    version: int
    layout: dict[str, Any] = Field(description="VariantLayout document (scene schema v1)")
    updated_at: datetime = Field(alias="updatedAt")

    @classmethod
    def of(cls, v: Variant) -> VariantOut:
        return cls(
            id=v.id,
            home_id=v.home_id,
            name=v.name,
            version=v.version,
            layout=v.layout,
            updated_at=v.updated_at,
        )


class VariantCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)
    name: str = Field(min_length=1, max_length=NAME_MAX)
    copy_from: UUID | None = Field(default=None, alias="copyFrom")


class VariantUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = Field(default=None, min_length=1, max_length=NAME_MAX)
    layout: dict[str, Any] | None = None

    @model_validator(mode="after")
    def _not_empty(self) -> VariantUpdate:
        if self.name is None and self.layout is None:
            raise ValueError("Provide name and/or layout")
        return self


@router.get("/homes/{home_id}/variants", response_model=list[VariantSummary], responses=ERRORS)
async def list_variants(home_id: UUID, actor: ActorDep, uow: UowDep) -> list[VariantSummary]:
    return [
        VariantSummary.of(v) for v in await use_cases.list_variants(uow, actor.user_id, home_id)
    ]


@router.post(
    "/homes/{home_id}/variants",
    response_model=VariantOut,
    status_code=status.HTTP_201_CREATED,
    responses=WRITE_ERRORS,
)
async def create_variant(
    home_id: UUID,
    body: VariantCreate,
    actor: ActorDep,
    uow: UowDep,
    container: ContainerDep,
    response: Response,
) -> VariantOut:
    variant = await use_cases.create_variant(
        uow, container.clock, actor.user_id, home_id, body.name, body.copy_from
    )
    response.headers["Location"] = f"/api/v1/variants/{variant.id}"
    response.headers["ETag"] = etag(variant.version)
    return VariantOut.of(variant)


@router.get("/variants/{variant_id}", response_model=VariantOut, responses=ERRORS)
async def get_variant(
    variant_id: UUID, actor: ActorDep, uow: UowDep, response: Response
) -> VariantOut:
    variant = await use_cases.get_variant(uow, actor.user_id, variant_id)
    response.headers["ETag"] = etag(variant.version)
    return VariantOut.of(variant)


@router.patch("/variants/{variant_id}", response_model=VariantOut, responses=WRITE_ERRORS)
async def update_variant(
    variant_id: UUID,
    body: VariantUpdate,
    actor: ActorDep,
    uow: UowDep,
    container: ContainerDep,
    response: Response,
    if_match: IfMatch = None,
) -> VariantOut:
    expected = parse_if_match(if_match)
    variant = await use_cases.update_variant(
        uow,
        container.clock,
        actor.user_id,
        variant_id,
        expected,
        name=body.name,
        layout=body.layout,
    )
    response.headers["ETag"] = etag(variant.version)
    return VariantOut.of(variant)


@router.delete(
    "/variants/{variant_id}", status_code=status.HTTP_204_NO_CONTENT, responses=WRITE_ERRORS
)
async def delete_variant(variant_id: UUID, actor: ActorDep, uow: UowDep) -> Response:
    await use_cases.delete_variant(uow, actor.user_id, variant_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
