"""Reconstruction jobs: start (202), poll, or follow progress with Server-Sent Events."""

from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncIterator
from datetime import datetime
from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import APIRouter, Request, Response, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from hometwin_api.application import reconstruction as cases
from hometwin_api.domain.model import TERMINAL_STATUSES, ReconstructionJob
from hometwin_api.infrastructure.db import SqlUnitOfWork

from ..deps import ActorDep, ContainerDep, UowDep
from ..etag import ERRORS, WRITE_ERRORS

router = APIRouter(prefix="/api/v1", tags=["reconstructions"])

RoomType = Literal[
    "living", "kitchen", "dining", "bedroom", "bathroom", "office",
    "hallway", "storage", "laundry", "balcony", "other",
]  # fmt: skip
Length = Annotated[float, Field(gt=0.3, le=50)]
SSE_POLL_SECONDS = 1.0
SSE_MAX_SECONDS = 600


class RoomRequest(BaseModel):
    """One room: the user's text (already parsed client-side, validated here) and its photos."""

    model_config = ConfigDict(extra="forbid", populate_by_name=True)
    ref: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{1,64}$")]
    name: Annotated[str, StringConstraints(min_length=1, max_length=120, strip_whitespace=True)]
    type: RoomType = "other"
    width: Length | None = None
    depth: Length | None = None
    height: Annotated[float, Field(ge=1.8, le=10)] | None = None
    photo_ids: list[UUID] = Field(default_factory=list, alias="photoIds", max_length=4)
    detect_furniture: bool = Field(
        default=False,
        alias="detectFurniture",
        description="Also detect furniture in the photos and propose where it stands (M3).",
    )


class ReconstructionIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    rooms: list[RoomRequest] = Field(min_length=1, max_length=20)


class ReconstructionOut(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    id: UUID
    home_id: UUID = Field(alias="homeId")
    status: Literal["queued", "running", "succeeded", "failed"]
    stage: str
    progress: int
    result: dict[str, Any] | None
    error: str | None
    created_at: datetime = Field(alias="createdAt")
    updated_at: datetime = Field(alias="updatedAt")

    @classmethod
    def of(cls, job: ReconstructionJob) -> ReconstructionOut:
        return cls(
            id=job.id,
            home_id=job.home_id,
            status=job.status,
            stage=job.stage,
            progress=job.progress,
            result=job.result,
            error=job.error,
            created_at=job.created_at,
            updated_at=job.updated_at,
        )


@router.post(
    "/homes/{home_id}/reconstructions",
    response_model=ReconstructionOut,
    status_code=status.HTTP_202_ACCEPTED,
    responses=WRITE_ERRORS,
)
async def start_reconstruction(
    home_id: UUID,
    body: ReconstructionIn,
    actor: ActorDep,
    uow: UowDep,
    container: ContainerDep,
    response: Response,
) -> ReconstructionOut:
    rooms = [
        {
            **r.model_dump(by_alias=True, exclude={"photo_ids"}),
            "photoIds": [str(p) for p in r.photo_ids],
        }
        for r in body.rooms
    ]
    job = await cases.start_reconstruction(
        uow, container.clock, container.queue, actor.user_id, home_id, rooms
    )
    response.headers["Location"] = f"/api/v1/reconstructions/{job.id}"
    return ReconstructionOut.of(job)


class PlanReadingIn(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)
    photo_id: UUID = Field(alias="photoId", description="The uploaded picture of the drawing")
    use_model: bool = Field(
        default=False,
        alias="useModel",
        description="Also ask the optional vision model, when the administrator enabled one.",
    )


class FeaturesOut(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    plan_model: bool = Field(
        alias="planModel",
        description="An external vision model can read drawings (the drawing leaves the server).",
    )


@router.get("/features", response_model=FeaturesOut, responses=ERRORS)
async def features(actor: ActorDep, container: ContainerDep) -> FeaturesOut:
    """Optional capabilities of this installation (M8)."""
    return FeaturesOut(plan_model=container.settings.plan_model != "off")


@router.post(
    "/homes/{home_id}/plan-readings",
    response_model=ReconstructionOut,
    status_code=status.HTTP_202_ACCEPTED,
    responses=WRITE_ERRORS,
)
async def start_plan_reading(
    home_id: UUID,
    body: PlanReadingIn,
    actor: ActorDep,
    uow: UowDep,
    container: ContainerDep,
    response: Response,
) -> ReconstructionOut:
    """Read a floor-plan drawing (M8). Follow it like a reconstruction (GET or events)."""
    job = await cases.start_plan_reading(
        uow,
        container.clock,
        container.queue,
        actor.user_id,
        home_id,
        body.photo_id,
        use_model=body.use_model and container.settings.plan_model != "off",
    )
    response.headers["Location"] = f"/api/v1/reconstructions/{job.id}"
    return ReconstructionOut.of(job)


@router.get("/reconstructions/{job_id}", response_model=ReconstructionOut, responses=ERRORS)
async def get_reconstruction(job_id: UUID, actor: ActorDep, uow: UowDep) -> ReconstructionOut:
    return ReconstructionOut.of(await cases.get_reconstruction(uow, actor.user_id, job_id))


@router.get(
    "/reconstructions/{job_id}/events",
    responses={200: {"content": {"text/event-stream": {}}}, **ERRORS},
    response_class=StreamingResponse,
)
async def reconstruction_events(
    job_id: UUID, request: Request, actor: ActorDep, uow: UowDep, container: ContainerDep
) -> StreamingResponse:
    """Server-Sent Events: one `progress` event per change, then `done` (polling fallback: GET)."""
    await cases.get_reconstruction(uow, actor.user_id, job_id)  # authorise before streaming

    async def stream() -> AsyncIterator[bytes]:
        last: tuple[str, str, int] | None = None
        loop = asyncio.get_running_loop()
        deadline = loop.time() + SSE_MAX_SECONDS
        while loop.time() < deadline and not await request.is_disconnected():
            async with SqlUnitOfWork(container.session_factory) as fresh:
                job = await cases.get_reconstruction(fresh, actor.user_id, job_id)
            state = (job.status, job.stage, job.progress)
            if state != last:
                last = state
                payload = ReconstructionOut.of(job).model_dump(mode="json", by_alias=True)
                event = "done" if job.status in TERMINAL_STATUSES else "progress"
                yield f"event: {event}\ndata: {json.dumps(payload)}\n\n".encode()
                if event == "done":
                    return
            else:
                yield b": keep-alive\n\n"
            await asyncio.sleep(SSE_POLL_SECONDS)

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )
