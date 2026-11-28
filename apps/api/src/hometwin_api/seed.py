"""Development seed: links the Keycloak demo user and gives them a sample home.

Usage (inside the api container): python -m hometwin_api.seed
Idempotent. Refuses to run when HOMETWIN_ENVIRONMENT=production.
"""

from __future__ import annotations

import asyncio
import os
import sys

from hometwin_api.application import use_cases
from hometwin_api.infrastructure.db import (
    SqlUnitOfWork,
    SystemClock,
    make_engine,
    make_session_factory,
)

# Fixed id of the demo user in infra/keycloak/hometwin-realm.json (becomes the OIDC `sub`).
DEMO_SUBJECT = "5f0c3b0e-8a7e-4a51-9a59-3c2d6e7f1a01"
SAMPLE_HOME = "Sample home"


async def seed(database_url: str, issuer: str) -> None:
    engine = make_engine(database_url)
    try:
        async with SqlUnitOfWork(make_session_factory(engine)) as uow:
            clock = SystemClock()
            user = await use_cases.provision_user(uow, clock, issuer, DEMO_SUBJECT)
            homes = await use_cases.list_homes(uow, user.id)
            if not any(h.name == SAMPLE_HOME for h in homes):
                await use_cases.create_home(uow, clock, user.id, SAMPLE_HOME)
                print("seed: created sample home for the demo user")
            else:
                print("seed: nothing to do")
    finally:
        await engine.dispose()


def main() -> None:
    if os.environ.get("HOMETWIN_ENVIRONMENT") == "production":
        sys.exit("seed: refusing to run in production")
    asyncio.run(
        seed(
            os.environ["HOMETWIN_DATABASE_URL"],
            os.environ.get("HOMETWIN_OIDC_ISSUER", "http://localhost:8080/realms/hometwin"),
        )
    )


if __name__ == "__main__":
    main()
