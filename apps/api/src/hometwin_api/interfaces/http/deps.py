"""FastAPI dependencies: container access, unit of work, authenticated session with CSRF check."""

from __future__ import annotations

import hmac
from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Annotated
from uuid import UUID

from fastapi import Depends, Request

from hometwin_api.infrastructure.db import SqlUnitOfWork
from hometwin_api.infrastructure.sessions import Session

from .container import Container
from .problems import ApiProblem

SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})
CSRF_HEADER = "X-CSRF-Token"


def get_container(request: Request) -> Container:
    container: Container = request.app.state.container
    return container


ContainerDep = Annotated[Container, Depends(get_container)]


async def get_uow(container: ContainerDep) -> AsyncIterator[SqlUnitOfWork]:
    async with SqlUnitOfWork(container.session_factory) as uow:
        yield uow


UowDep = Annotated[SqlUnitOfWork, Depends(get_uow)]


@dataclass(frozen=True, slots=True)
class Actor:
    user_id: UUID
    session_id: str
    session: Session


def _unauthorized() -> ApiProblem:
    return ApiProblem(401, "unauthenticated", "Unauthorized", "Authentication required")


def check_origin(request: Request, container: Container) -> None:
    """Reject cross-site state-changing requests (defence in depth on top of SameSite + CSRF)."""
    origin = request.headers.get("origin")
    if origin is not None and origin.rstrip("/") not in container.settings.allowed_origins:
        raise ApiProblem(403, "bad-origin", "Forbidden", "Cross-origin request rejected")


async def optional_actor(request: Request, container: ContainerDep) -> Actor | None:
    """The signed-in actor, or None. Only for endpoints that must answer anonymous callers."""
    session_id = request.cookies.get(container.settings.session_cookie_name)
    if not session_id:
        return None
    session = await container.sessions.get(session_id)
    if session is None:
        return None
    return Actor(user_id=session.user_id, session_id=session_id, session=session)


async def require_actor(request: Request, container: ContainerDep) -> Actor:
    actor = await optional_actor(request, container)
    if actor is None:
        raise _unauthorized()
    session, session_id = actor.session, actor.session_id
    if request.method not in SAFE_METHODS:
        check_origin(request, container)
        token = request.headers.get(CSRF_HEADER, "")
        if not hmac.compare_digest(token.encode(), session.csrf_token.encode()):
            raise ApiProblem(403, "csrf-failed", "Forbidden", "Missing or invalid CSRF token")
    return Actor(user_id=session.user_id, session_id=session_id, session=session)


ActorDep = Annotated[Actor, Depends(require_actor)]
OptionalActorDep = Annotated[Actor | None, Depends(optional_actor)]
