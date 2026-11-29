"""Photos of a home: upload (multipart), list with short-lived URLs, delete."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, File, Form, Response, UploadFile, status
from pydantic import BaseModel, ConfigDict, Field

from hometwin_api.application import photos as photo_cases
from hometwin_api.domain.errors import InvalidInputError
from hometwin_api.domain.model import Photo

from ..container import Container
from ..deps import ActorDep, ContainerDep, UowDep
from ..etag import ERRORS, WRITE_ERRORS

router = APIRouter(prefix="/api/v1", tags=["photos"])


class PhotoOut(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    id: UUID
    width: int
    height: int
    size_bytes: int = Field(alias="sizeBytes")
    focal_35mm: float | None = Field(alias="focal35mm")
    room_id: str | None = Field(alias="roomId")
    quality: dict[str, Any] = Field(description="meanLuminance, sharpness, issues[]")
    url: str = Field(description="Presigned GET URL, valid for a few minutes")
    created_at: datetime = Field(alias="createdAt")

    @classmethod
    def of(cls, p: Photo, container: Container) -> PhotoOut:
        return cls(
            id=p.id,
            width=p.width,
            height=p.height,
            size_bytes=p.size_bytes,
            focal_35mm=p.focal_35mm,
            room_id=p.room_id,
            quality=p.quality,
            url=container.storage.presign_get(p.storage_key),
            created_at=p.created_at,
        )


@router.post(
    "/homes/{home_id}/photos",
    response_model=PhotoOut,
    status_code=status.HTTP_201_CREATED,
    responses={**WRITE_ERRORS, 413: {}},
)
async def upload_photo(
    home_id: UUID,
    file: Annotated[UploadFile, File(description="JPEG, PNG or WebP, max 15 MB")],
    actor: ActorDep,
    uow: UowDep,
    container: ContainerDep,
    room_id: Annotated[str | None, Form(alias="roomId", max_length=64)] = None,
) -> PhotoOut:
    data = await file.read(photo_cases.MAX_PHOTO_BYTES + 1)
    if not data:
        raise InvalidInputError("Empty file")
    photo = await photo_cases.upload_photo(
        uow,
        container.clock,
        container.storage,
        container.image_processor,
        container.scanner,
        actor.user_id,
        home_id,
        data,
        room_id,
    )
    return PhotoOut.of(photo, container)


@router.get("/homes/{home_id}/photos", response_model=list[PhotoOut], responses=ERRORS)
async def list_photos(
    home_id: UUID, actor: ActorDep, uow: UowDep, container: ContainerDep
) -> list[PhotoOut]:
    photos = await photo_cases.list_photos(uow, actor.user_id, home_id)
    return [PhotoOut.of(p, container) for p in photos]


@router.delete("/photos/{photo_id}", status_code=status.HTTP_204_NO_CONTENT, responses=ERRORS)
async def delete_photo(
    photo_id: UUID, actor: ActorDep, uow: UowDep, container: ContainerDep
) -> Response:
    await photo_cases.delete_photo(uow, container.storage, actor.user_id, photo_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
