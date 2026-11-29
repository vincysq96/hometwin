"""The signed-in user's own data: export everything (ZIP) or erase the account (GDPR)."""

from __future__ import annotations

from collections.abc import Iterator
from typing import Literal

import structlog
from fastapi import APIRouter, Response, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict

from hometwin_api.application import account as cases

from ..deps import ActorDep, ContainerDep, UowDep
from ..etag import ERRORS, WRITE_ERRORS

router = APIRouter(prefix="/api/v1/account", tags=["account"])
log = structlog.get_logger("hometwin.api.account")


class AccountDeletion(BaseModel):
    """The exact phrase guards against accidental calls (the UI asks the user to type it)."""

    model_config = ConfigDict(extra="forbid")
    confirm: Literal["delete my account"]


@router.get(
    "/export",
    response_class=StreamingResponse,
    responses={200: {"content": {"application/zip": {}}}, **ERRORS},
)
async def export_account(
    actor: ActorDep, uow: UowDep, container: ContainerDep
) -> StreamingResponse:
    """Everything stored about the caller: homes, geometry, variants, photos and reconstruction
    results, as a ZIP (account.json + photos/)."""
    f = await cases.export_zip(uow, container.storage, container.clock, actor.user_id)

    def chunks() -> Iterator[bytes]:
        try:
            while chunk := f.read(64 * 1024):
                yield chunk
        finally:
            f.close()

    day = container.clock.now().strftime("%Y%m%d")
    log.info("account_exported", user_id=str(actor.user_id))
    return StreamingResponse(
        chunks(),
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="hometwin-export-{day}.zip"',
            "Cache-Control": "no-store",
        },
    )


@router.delete("", status_code=status.HTTP_204_NO_CONTENT, responses=WRITE_ERRORS)
async def delete_account(
    body: AccountDeletion, actor: ActorDep, uow: UowDep, container: ContainerDep
) -> Response:
    """Erase the account: every home with its variants, photos (also from object storage) and
    jobs, then the local user and all its sessions. Signing in again starts an empty account."""
    homes = await cases.delete_account(uow, container.storage, actor.user_id)
    await container.sessions.delete_all_for_user(actor.user_id)
    log.info("account_deleted", user_id=str(actor.user_id), homes=homes)
    response = Response(status_code=status.HTTP_204_NO_CONTENT)
    response.delete_cookie(
        container.settings.session_cookie_name, path="/", secure=True, httponly=True, samesite="lax"
    )
    return response
