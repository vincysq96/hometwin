"""Minimal, strict OIDC relying party (Authorization Code + PKCE, confidential client).

Implemented on top of httpx and joserfc instead of a framework integration so that every check
is explicit and unit-tested: issuer, audience, expiry, nonce, signature algorithm allow-list.
"""

from __future__ import annotations

import base64
import hashlib
import secrets
import time
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlencode

import httpx
from joserfc import jwt
from joserfc.errors import InvalidKeyIdError, JoseError
from joserfc.jwk import KeySet

ALLOWED_ALGS = ("RS256", "PS256", "ES256")
_METADATA_TTL = 3600.0


class OidcError(Exception):
    """Any failure in the OIDC flow. Message is safe to log, never shown verbatim to users."""


@dataclass(frozen=True, slots=True)
class PkcePair:
    verifier: str
    challenge: str

    @classmethod
    def generate(cls) -> PkcePair:
        verifier = secrets.token_urlsafe(64)
        digest = hashlib.sha256(verifier.encode("ascii")).digest()
        challenge = base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")
        return cls(verifier, challenge)


@dataclass(frozen=True, slots=True)
class IdentityClaims:
    issuer: str
    subject: str
    display_name: str | None
    id_token: str


class OidcClient:
    def __init__(
        self,
        *,
        issuer: str,
        discovery_url: str,
        client_id: str,
        client_secret: str,
        scopes: str,
        http: httpx.AsyncClient,
        leeway_seconds: int = 60,
    ) -> None:
        self._issuer = issuer
        self._discovery_url = discovery_url
        self._client_id = client_id
        self._client_secret = client_secret
        self._scopes = scopes
        self._http = http
        self._leeway = leeway_seconds
        self._metadata: dict[str, Any] | None = None
        self._metadata_at = 0.0
        self._jwks: KeySet | None = None

    async def metadata(self) -> dict[str, Any]:
        if self._metadata is None or time.monotonic() - self._metadata_at > _METADATA_TTL:
            data = await self._get_json(self._discovery_url)
            if data.get("issuer") != self._issuer:
                raise OidcError("Discovery issuer does not match configured issuer")
            for key in ("authorization_endpoint", "token_endpoint", "jwks_uri"):
                if not isinstance(data.get(key), str):
                    raise OidcError(f"Discovery document lacks {key}")
            self._metadata, self._metadata_at = data, time.monotonic()
        return self._metadata

    async def authorization_url(
        self, *, redirect_uri: str, state: str, nonce: str, code_challenge: str
    ) -> str:
        meta = await self.metadata()
        query = urlencode(
            {
                "response_type": "code",
                "client_id": self._client_id,
                "redirect_uri": redirect_uri,
                "scope": self._scopes,
                "state": state,
                "nonce": nonce,
                "code_challenge": code_challenge,
                "code_challenge_method": "S256",
            }
        )
        return f"{meta['authorization_endpoint']}?{query}"

    async def exchange_code(
        self, *, code: str, code_verifier: str, redirect_uri: str, nonce: str
    ) -> IdentityClaims:
        meta = await self.metadata()
        try:
            resp = await self._http.post(
                meta["token_endpoint"],
                data={
                    "grant_type": "authorization_code",
                    "code": code,
                    "redirect_uri": redirect_uri,
                    "code_verifier": code_verifier,
                },
                auth=(self._client_id, self._client_secret),
                headers={"Accept": "application/json"},
            )
        except httpx.HTTPError as exc:
            raise OidcError("Token endpoint unreachable") from exc
        if resp.status_code != httpx.codes.OK:
            raise OidcError(f"Token endpoint returned HTTP {resp.status_code}")
        id_token = resp.json().get("id_token")
        if not isinstance(id_token, str):
            raise OidcError("Token response has no id_token")
        return await self.validate_id_token(id_token, nonce)

    async def validate_id_token(self, id_token: str, nonce: str) -> IdentityClaims:
        claims = await self._decode(id_token)
        registry = jwt.JWTClaimsRegistry(
            leeway=self._leeway,
            iss={"essential": True, "value": self._issuer},
            aud={"essential": True, "value": self._client_id},
            sub={"essential": True},
            exp={"essential": True},
            iat={"essential": True},
            nonce={"essential": True, "value": nonce},
        )
        try:
            registry.validate(claims)
        except JoseError as exc:
            raise OidcError(f"Invalid id_token claims: {exc.error}: {exc.description}") from exc
        # With several audiences, the azp claim must name us (OIDC Core 3.1.3.7).
        aud = claims.get("aud")
        if isinstance(aud, list) and len(aud) > 1 and claims.get("azp") != self._client_id:
            raise OidcError("id_token azp does not match client")
        name = claims.get("name") or claims.get("preferred_username")
        return IdentityClaims(
            issuer=self._issuer,
            subject=str(claims["sub"]),
            display_name=str(name)[:120] if name else None,
            id_token=id_token,
        )

    async def end_session_url(
        self, *, id_token_hint: str, post_logout_redirect_uri: str
    ) -> str | None:
        meta = await self.metadata()
        endpoint = meta.get("end_session_endpoint")
        if not isinstance(endpoint, str):
            return None
        query = urlencode(
            {
                "id_token_hint": id_token_hint,
                "post_logout_redirect_uri": post_logout_redirect_uri,
                "client_id": self._client_id,
            }
        )
        return f"{endpoint}?{query}"

    async def _decode(self, id_token: str) -> dict[str, Any]:
        for attempt in range(2):
            keys = await self._keyset(refresh=attempt == 1)
            try:
                token = jwt.decode(id_token, keys, algorithms=list(ALLOWED_ALGS))
            except InvalidKeyIdError as exc:
                # Unknown kid: the provider may have rotated keys; refetch once.
                if attempt == 0:
                    continue
                raise OidcError("id_token signed with unknown key") from exc
            except JoseError as exc:
                raise OidcError(f"Invalid id_token: {exc.error}: {exc.description}") from exc
            return dict(token.claims)
        raise OidcError("id_token could not be verified")  # pragma: no cover - loop always returns

    async def _keyset(self, *, refresh: bool) -> KeySet:
        if self._jwks is None or refresh:
            meta = await self.metadata()
            self._jwks = KeySet.import_key_set(await self._get_json(meta["jwks_uri"]))  # type: ignore[arg-type]
        return self._jwks

    async def _get_json(self, url: str) -> dict[str, Any]:
        try:
            resp = await self._http.get(url, headers={"Accept": "application/json"})
        except httpx.HTTPError as exc:
            raise OidcError(f"OIDC provider unreachable: {url}") from exc
        if resp.status_code != httpx.codes.OK:
            raise OidcError(f"OIDC provider returned HTTP {resp.status_code} for {url}")
        data = resp.json()
        if not isinstance(data, dict):
            raise OidcError("OIDC provider returned non-object JSON")
        return data
