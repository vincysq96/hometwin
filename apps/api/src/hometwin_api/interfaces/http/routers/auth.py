"""OIDC login/logout for the browser (Backend-for-Frontend). Tokens never reach JavaScript."""

from __future__ import annotations

import secrets
from typing import Annotated

import structlog
from fastapi import APIRouter, Query, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field

from hometwin_api.application import use_cases
from hometwin_api.infrastructure.oidc import OidcError, PkcePair
from hometwin_api.infrastructure.sessions import LoginState

from ..deps import ActorDep, ContainerDep, OptionalActorDep, UowDep
from ..problems import Problem

router = APIRouter(prefix="/api/auth", tags=["auth"])
log = structlog.get_logger("hometwin.api.auth")

MAX_RETURN_TO = 512


def safe_return_to(value: str | None) -> str:
    """Only same-origin relative paths are allowed (prevents open redirects)."""
    if (
        not value
        or len(value) > MAX_RETURN_TO
        or not value.startswith("/")
        or value.startswith("//")
        or "\\" in value
        or any(ord(c) < 0x20 for c in value)
    ):
        return "/"
    return value


class SessionUser(BaseModel):
    id: str
    display_name: str | None = Field(alias="displayName")
    model_config = {"populate_by_name": True}


class SessionInfo(BaseModel):
    authenticated: bool
    user: SessionUser | None = None
    csrf_token: str | None = Field(default=None, alias="csrfToken")
    model_config = {"populate_by_name": True}


class LogoutResult(BaseModel):
    logout_url: str | None = Field(alias="logoutUrl")
    model_config = {"populate_by_name": True}


@router.get("/login", status_code=302, response_class=RedirectResponse)
async def login(
    container: ContainerDep,
    return_to: Annotated[str | None, Query(alias="returnTo", max_length=MAX_RETURN_TO)] = None,
) -> RedirectResponse:
    """Start the Authorization Code + PKCE flow."""
    state, nonce, pkce = secrets.token_urlsafe(32), secrets.token_urlsafe(32), PkcePair.generate()
    await container.sessions.put_login_state(
        state,
        LoginState(code_verifier=pkce.verifier, nonce=nonce, return_to=safe_return_to(return_to)),
    )
    url = await container.oidc.authorization_url(
        redirect_uri=container.settings.redirect_uri,
        state=state,
        nonce=nonce,
        code_challenge=pkce.challenge,
    )
    return RedirectResponse(url, status_code=302, headers={"Cache-Control": "no-store"})


@router.get("/callback", status_code=302, response_class=RedirectResponse)
async def callback(
    container: ContainerDep,
    uow: UowDep,
    state: Annotated[str, Query(max_length=256)] = "",
    code: Annotated[str, Query(max_length=4096)] = "",
    error: Annotated[str | None, Query(max_length=256)] = None,
) -> RedirectResponse:
    """OIDC redirect target: validates state, exchanges the code, opens a server-side session."""
    web = container.settings.web_origin
    failure = RedirectResponse(f"{web}/?authError=1", status_code=302)
    login_state = await container.sessions.pop_login_state(state) if state else None
    if error or login_state is None or not code:
        log.warning("login_rejected", reason="provider_error" if error else "bad_state_or_code")
        return failure
    try:
        identity = await container.oidc.exchange_code(
            code=code,
            code_verifier=login_state.code_verifier,
            redirect_uri=container.settings.redirect_uri,
            nonce=login_state.nonce,
        )
    except OidcError as exc:
        log.warning("login_failed", reason=str(exc))
        return failure
    user = await use_cases.provision_user(uow, container.clock, identity.issuer, identity.subject)
    session_id, _ = await container.sessions.create(
        user.id, identity.display_name, identity.id_token
    )
    log.info("login_succeeded", user_id=str(user.id))
    response = RedirectResponse(f"{web}{login_state.return_to}", status_code=302)
    response.set_cookie(
        container.settings.session_cookie_name,
        session_id,
        max_age=container.settings.session_ttl_seconds,
        path="/",
        secure=True,
        httponly=True,
        samesite="lax",
    )
    response.headers["Cache-Control"] = "no-store"
    return response


@router.get(
    "/session",
    response_model=SessionInfo,
    response_model_exclude_none=True,
)
async def session(actor: OptionalActorDep, response: Response) -> SessionInfo:
    """Whether the caller is signed in; if so, the user and the CSRF token to send as
    X-CSRF-Token on state-changing requests. Always 200 so anonymous visits are not errors."""
    response.headers["Cache-Control"] = "no-store"
    if actor is None:
        return SessionInfo(authenticated=False)
    return SessionInfo(
        authenticated=True,
        user=SessionUser(id=str(actor.user_id), display_name=actor.session.display_name),
        csrf_token=actor.session.csrf_token,
    )


@router.post(
    "/logout",
    response_model=LogoutResult,
    responses={401: {"model": Problem}, 403: {"model": Problem}},
)
async def logout(
    actor: ActorDep, container: ContainerDep, request: Request, response: Response
) -> LogoutResult:
    """End the local session; returns the provider logout URL the browser should visit."""
    await container.sessions.delete(actor.session_id)
    response.delete_cookie(
        container.settings.session_cookie_name, path="/", secure=True, httponly=True, samesite="lax"
    )
    try:
        url = await container.oidc.end_session_url(
            id_token_hint=actor.session.id_token,
            post_logout_redirect_uri=f"{container.settings.web_origin}{container.settings.oidc_post_logout_path}",
        )
    except OidcError:
        url = None
    log.info("logout", user_id=str(actor.user_id), path=request.url.path)
    return LogoutResult(logout_url=url)
