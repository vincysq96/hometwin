"""An in-process OIDC provider for tests: real RSA keys, real JWT signatures, real discovery.

Served through httpx.MockTransport so the production OidcClient code path is exercised unchanged.
"""

from __future__ import annotations

import secrets
import time
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import parse_qs

import httpx
from joserfc import jwt
from joserfc.jwk import KeySet, OctKey, RSAKey

ISSUER = "https://idp.test/realms/hometwin"
CLIENT_ID = "hometwin-web"
CLIENT_SECRET = "test-client-secret"
DISCOVERY = f"{ISSUER}/.well-known/openid-configuration"


@dataclass
class FakeOidcProvider:
    key: RSAKey = field(default_factory=lambda: RSAKey.generate_key(2048, parameters={"kid": "k1"}))
    codes: dict[str, dict[str, Any]] = field(default_factory=dict)
    token_status: int = 200
    published_keys: list[RSAKey] | None = None

    def metadata(self) -> dict[str, Any]:
        return {
            "issuer": ISSUER,
            "authorization_endpoint": f"{ISSUER}/protocol/openid-connect/auth",
            "token_endpoint": f"{ISSUER}/protocol/openid-connect/token",
            "jwks_uri": f"{ISSUER}/protocol/openid-connect/certs",
            "end_session_endpoint": f"{ISSUER}/protocol/openid-connect/logout",
        }

    def sign(
        self, claims: dict[str, Any], *, key: RSAKey | OctKey | None = None, alg: str = "RS256"
    ) -> str:
        signing_key = key or self.key
        header = {"alg": alg, "kid": signing_key.kid or "k1"}
        return jwt.encode(header, claims, signing_key)

    def claims(self, *, sub: str, nonce: str, **overrides: Any) -> dict[str, Any]:
        now = int(time.time())
        base: dict[str, Any] = {
            "iss": ISSUER,
            "aud": CLIENT_ID,
            "sub": sub,
            "iat": now,
            "exp": now + 300,
            "nonce": nonce,
            "name": f"User {sub}",
        }
        base.update(overrides)
        return {k: v for k, v in base.items() if v is not None}

    def issue_code(self, *, sub: str, nonce: str, **overrides: Any) -> str:
        """Simulate the user authenticating at the provider; returns the authorization code."""
        code = secrets.token_urlsafe(16)
        self.codes[code] = self.claims(sub=sub, nonce=nonce, **overrides)
        return code

    def handler(self, request: httpx.Request) -> httpx.Response:
        url = str(request.url).split("?")[0]
        meta = self.metadata()
        if url == DISCOVERY:
            return httpx.Response(200, json=meta)
        if url == meta["jwks_uri"]:
            keys = self.published_keys if self.published_keys is not None else [self.key]
            return httpx.Response(200, json=KeySet(keys).as_dict(private=False))  # type: ignore[arg-type]
        if url == meta["token_endpoint"] and request.method == "POST":
            if self.token_status != 200:
                return httpx.Response(self.token_status, json={"error": "server_error"})
            form = parse_qs(request.content.decode())
            claims = self.codes.pop(form.get("code", [""])[0], None)
            if claims is None or not form.get("code_verifier"):
                return httpx.Response(400, json={"error": "invalid_grant"})
            return httpx.Response(200, json={"id_token": self.sign(claims), "token_type": "Bearer"})
        return httpx.Response(404)

    def http_client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(transport=httpx.MockTransport(self.handler))
