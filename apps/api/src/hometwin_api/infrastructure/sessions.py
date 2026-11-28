"""Server-side sessions and one-time OIDC login state, stored in Redis.

The browser only ever holds an opaque random session id. Redis keys use a SHA-256 of that id, so a
Redis dump does not reveal usable cookies.
"""

from __future__ import annotations

import hashlib
import json
import secrets
import time
from dataclasses import asdict, dataclass
from uuid import UUID

from redis.asyncio import Redis

_SESSION_PREFIX = "session:"
_USER_SESSIONS_PREFIX = "user-sessions:"
_STATE_PREFIX = "oidc-state:"
LOGIN_STATE_TTL = 600


def _digest(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


@dataclass(frozen=True, slots=True)
class Session:
    user_id: UUID
    csrf_token: str
    display_name: str | None
    id_token: str
    created_at: float
    last_seen: float


@dataclass(frozen=True, slots=True)
class LoginState:
    code_verifier: str
    nonce: str
    return_to: str


class SessionStore:
    def __init__(self, redis: Redis, *, ttl_seconds: int, idle_seconds: int) -> None:
        self._r = redis
        self._ttl = ttl_seconds
        self._idle = idle_seconds

    async def create(
        self, user_id: UUID, display_name: str | None, id_token: str
    ) -> tuple[str, Session]:
        session_id = secrets.token_urlsafe(32)
        now = time.time()
        session = Session(
            user_id=user_id,
            csrf_token=secrets.token_urlsafe(32),
            display_name=display_name,
            id_token=id_token,
            created_at=now,
            last_seen=now,
        )
        await self._save(session_id, session)
        await self._r.sadd(f"{_USER_SESSIONS_PREFIX}{user_id}", _digest(session_id))
        return session_id, session

    async def get(self, session_id: str) -> Session | None:
        raw = await self._r.get(_SESSION_PREFIX + _digest(session_id))
        if raw is None:
            return None
        data = json.loads(raw)
        session = Session(**{**data, "user_id": UUID(data["user_id"])})
        now = time.time()
        if now - session.created_at > self._ttl or now - session.last_seen > self._idle:
            await self.delete(session_id)
            return None
        touched = Session(**{**asdict(session), "last_seen": now})
        await self._save(session_id, touched)
        return touched

    async def delete(self, session_id: str) -> None:
        await self._r.delete(_SESSION_PREFIX + _digest(session_id))

    async def delete_all_for_user(self, user_id: UUID) -> None:
        key = f"{_USER_SESSIONS_PREFIX}{user_id}"
        digests: set[bytes | str] = await self._r.smembers(key)
        if digests:
            await self._r.delete(
                *(_SESSION_PREFIX + (d.decode() if isinstance(d, bytes) else d) for d in digests)
            )
        await self._r.delete(key)

    async def _save(self, session_id: str, session: Session) -> None:
        remaining = max(1, int(self._ttl - (time.time() - session.created_at)))
        payload = json.dumps({**asdict(session), "user_id": str(session.user_id)})
        await self._r.set(
            _SESSION_PREFIX + _digest(session_id), payload, ex=min(remaining, self._idle)
        )

    # --- one-time login state (state -> verifier, nonce, return_to) ---------------------------

    async def put_login_state(self, state: str, value: LoginState) -> None:
        await self._r.set(
            _STATE_PREFIX + _digest(state), json.dumps(asdict(value)), ex=LOGIN_STATE_TTL
        )

    async def pop_login_state(self, state: str) -> LoginState | None:
        raw = await self._r.getdel(_STATE_PREFIX + _digest(state))
        return None if raw is None else LoginState(**json.loads(raw))
