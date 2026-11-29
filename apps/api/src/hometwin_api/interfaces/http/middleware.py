"""Cross-cutting HTTP middleware: correlation ID + access log, security headers, rate limiting."""

from __future__ import annotations

import json
import re
import time
import uuid
from collections.abc import Awaitable, Callable

import structlog
from fastapi import FastAPI, Request, Response
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from hometwin_api.infrastructure.observability import correlation_id

from .problems import problem_response

_REQUEST_ID = re.compile(r"^[A-Za-z0-9._-]{8,64}$")
log = structlog.get_logger("hometwin.api.access")

Next = Callable[[Request], Awaitable[Response]]

# The API serves JSON only: nothing may be rendered, framed or embedded from it.
_API_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
_DOCS_CSP = (
    "default-src 'none'; script-src 'self' https://cdn.jsdelivr.net; "
    "style-src 'self' https://cdn.jsdelivr.net; img-src 'self' data: https://fastapi.tiangolo.com; "
    "connect-src 'self'; frame-ancestors 'none'; base-uri 'none'"
)


def install_middleware(app: FastAPI, *, hsts: bool, docs_enabled: bool) -> None:
    @app.middleware("http")
    async def rate_limit(request: Request, call_next: Next) -> Response:
        container = request.app.state.container
        path = request.url.path
        if path.startswith("/api/") and path not in {"/api/healthz", "/api/readyz"}:
            # Strict bucket only for the login flow (brute force / state flooding); the session
            # probe runs on every page load and uses the general bucket.
            is_auth = path in {"/api/auth/login", "/api/auth/callback"}
            limit = (
                container.settings.rate_limit_auth_per_minute
                if is_auth
                else container.settings.rate_limit_per_minute
            )
            client = request.client.host if request.client else "unknown"
            decision = await container.rate_limiter.hit("auth" if is_auth else "api", client, limit)
            if not decision.allowed:
                return problem_response(
                    request,
                    429,
                    "rate-limited",
                    "Too Many Requests",
                    headers={"Retry-After": str(decision.reset_after)},
                )
        return await call_next(request)

    @app.middleware("http")
    async def security_headers(request: Request, call_next: Next) -> Response:
        response = await call_next(request)
        is_docs = docs_enabled and request.url.path.startswith(("/api/docs", "/api/openapi"))
        h = response.headers
        h.setdefault("Content-Security-Policy", _DOCS_CSP if is_docs else _API_CSP)
        h["X-Content-Type-Options"] = "nosniff"
        h["Referrer-Policy"] = "no-referrer"
        h["X-Frame-Options"] = "DENY"
        h["Cross-Origin-Opener-Policy"] = "same-origin"
        h["Cross-Origin-Resource-Policy"] = "same-origin"
        h["Permissions-Policy"] = "camera=(), microphone=(), geolocation=(), payment=()"
        h.setdefault("Cache-Control", "no-store")
        if hsts:
            h["Strict-Transport-Security"] = "max-age=63072000; includeSubDomains"
        return response

    # Registered last = outermost: every log line, including errors above, carries the ID.
    @app.middleware("http")
    async def correlation(request: Request, call_next: Next) -> Response:
        incoming = request.headers.get("x-request-id", "")
        cid = incoming if _REQUEST_ID.match(incoming) else uuid.uuid4().hex
        token = correlation_id.set(cid)
        start = time.perf_counter()
        try:
            try:
                response = await call_next(request)
            except Exception as exc:
                log.exception(
                    "unhandled_error", path=request.url.path, error_type=type(exc).__name__
                )
                response = problem_response(request, 500, "internal-error", "Internal Server Error")
            response.headers["X-Request-ID"] = cid
            route = request.scope.get("route")
            # No client IP, query string or user agent in logs (personal data minimisation).
            log.info(
                "request",
                method=request.method,
                route=getattr(route, "path", "unmatched"),
                status=response.status_code,
                duration_ms=round((time.perf_counter() - start) * 1000, 1),
            )
        finally:
            correlation_id.reset(token)
        return response


class BodySizeLimitMiddleware:
    """Rejects request bodies above `max_bytes` with 413, checking Content-Length up front and
    counting streamed chunks (chunked encoding cannot bypass the limit)."""

    UPLOAD_PATH = re.compile(r"^/api/v1/homes/[^/]+/photos$")

    def __init__(self, app: ASGIApp, max_bytes: int, max_upload_bytes: int | None = None) -> None:
        self.app = app
        self.max_bytes = max_bytes
        self.max_upload_bytes = max_upload_bytes or max_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        limit = (
            self.max_upload_bytes
            if scope.get("method") == "POST" and self.UPLOAD_PATH.match(scope.get("path", ""))
            else self.max_bytes
        )
        declared = dict(scope.get("headers", [])).get(b"content-length")
        if declared is not None and declared.isdigit() and int(declared) > limit:
            await self._reject(scope, send, limit)
            return
        received = 0
        too_large = False
        rejected = False

        async def counting_receive() -> Message:
            nonlocal received, too_large
            if too_large:
                return {"type": "http.request", "body": b"", "more_body": False}
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > limit:
                    # Frameworks turn exceptions raised here into 400s, so truncate the body
                    # instead and replace whatever response the app produces with 413.
                    too_large = True
                    return {"type": "http.request", "body": b"", "more_body": False}
            return message

        async def guarded_send(message: Message) -> None:
            nonlocal rejected
            if not too_large:
                await send(message)
            elif not rejected:
                rejected = True
                await self._reject(scope, send, limit)

        await self.app(scope, counting_receive, guarded_send)

    async def _reject(self, scope: Scope, send: Send, limit: int) -> None:
        body = json.dumps(
            {
                "type": "urn:hometwin:problem:payload-too-large",
                "title": "Content Too Large",
                "status": 413,
                "detail": f"Request body exceeds {limit} bytes",
                "instance": scope.get("path"),
            }
        ).encode()
        await send(
            {
                "type": "http.response.start",
                "status": 413,
                "headers": [
                    (b"content-type", b"application/problem+json"),
                    (b"content-length", str(len(body)).encode()),
                ],
            }
        )
        await send({"type": "http.response.body", "body": body})
