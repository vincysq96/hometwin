"""Fixed-window rate limiter backed by Redis (shared across API replicas)."""

from __future__ import annotations

import hashlib
import time
from dataclasses import dataclass

from redis.asyncio import Redis


@dataclass(frozen=True, slots=True)
class RateDecision:
    allowed: bool
    limit: int
    remaining: int
    reset_after: int


class RateLimiter:
    def __init__(self, redis: Redis, *, window_seconds: int = 60) -> None:
        self._r = redis
        self._window = window_seconds

    async def hit(self, bucket: str, client: str, limit: int) -> RateDecision:
        now = int(time.time())
        window_start = now - now % self._window
        # Hash the client key: no raw IP addresses at rest (GDPR data minimisation).
        client_hash = hashlib.sha256(client.encode()).hexdigest()[:32]
        key = f"ratelimit:{bucket}:{client_hash}:{window_start}"
        async with self._r.pipeline(transaction=True) as pipe:
            pipe.incr(key)
            pipe.expire(key, self._window + 1)
            count, _ = await pipe.execute()
        reset_after = window_start + self._window - now
        return RateDecision(
            allowed=int(count) <= limit,
            limit=limit,
            remaining=max(0, limit - int(count)),
            reset_after=reset_after,
        )
