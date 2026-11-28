import base64
import hashlib
import json
import time

import httpx
import pytest
from joserfc.jwk import OctKey, RSAKey

from hometwin_api.infrastructure.oidc import OidcClient, OidcError, PkcePair
from tests.fake_oidc import CLIENT_ID, CLIENT_SECRET, DISCOVERY, ISSUER, FakeOidcProvider


def make_client(provider: FakeOidcProvider, issuer: str = ISSUER) -> OidcClient:
    return OidcClient(
        issuer=issuer,
        discovery_url=DISCOVERY,
        client_id=CLIENT_ID,
        client_secret=CLIENT_SECRET,
        scopes="openid profile",
        http=provider.http_client(),
        leeway_seconds=0,
    )


@pytest.fixture
def provider() -> FakeOidcProvider:
    return FakeOidcProvider()


def test_pkce_pair_is_s256() -> None:
    pair = PkcePair.generate()
    expected = base64.urlsafe_b64encode(hashlib.sha256(pair.verifier.encode()).digest())
    assert pair.challenge == expected.rstrip(b"=").decode()
    assert 43 <= len(pair.verifier) <= 128


async def test_authorization_url_contains_pkce_and_nonce(provider: FakeOidcProvider) -> None:
    url = await make_client(provider).authorization_url(
        redirect_uri="https://app/cb", state="s", nonce="n", code_challenge="c"
    )
    assert url.startswith(provider.metadata()["authorization_endpoint"])
    for part in ("code_challenge_method=S256", "state=s", "nonce=n", "response_type=code"):
        assert part in url


async def test_rejects_discovery_with_other_issuer(provider: FakeOidcProvider) -> None:
    with pytest.raises(OidcError, match="issuer"):
        await make_client(provider, issuer="https://evil.test").metadata()


async def test_valid_token(provider: FakeOidcProvider) -> None:
    token = provider.sign(provider.claims(sub="alice", nonce="n1"))
    identity = await make_client(provider).validate_id_token(token, "n1")
    assert identity.subject == "alice"
    assert identity.issuer == ISSUER
    assert identity.display_name == "User alice"


@pytest.mark.parametrize(
    ("override", "match"),
    [
        ({"nonce": "other"}, "nonce"),
        ({"aud": "someone-else"}, "aud"),
        ({"iss": "https://evil.test"}, "iss"),
        ({"exp": int(time.time()) - 10}, "exp|expired"),
        ({"sub": None}, "sub"),
    ],
)
async def test_rejects_bad_claims(
    provider: FakeOidcProvider, override: dict[str, object], match: str
) -> None:
    claims = {**provider.claims(sub="alice", nonce="n1"), **override}
    claims = {k: v for k, v in claims.items() if v is not None}
    with pytest.raises(OidcError, match=match):
        await make_client(provider).validate_id_token(provider.sign(claims), "n1")


async def test_rejects_multi_audience_without_azp(provider: FakeOidcProvider) -> None:
    claims = provider.claims(sub="a", nonce="n", aud=[CLIENT_ID, "other"])
    with pytest.raises(OidcError, match="azp"):
        await make_client(provider).validate_id_token(provider.sign(claims), "n")


async def test_rejects_token_signed_by_unknown_key(provider: FakeOidcProvider) -> None:
    attacker = RSAKey.generate_key(2048, parameters={"kid": "k1"})
    token = provider.sign(provider.claims(sub="a", nonce="n"), key=attacker)
    with pytest.raises(OidcError):
        await make_client(provider).validate_id_token(token, "n")


async def test_rejects_symmetric_algorithm(provider: FakeOidcProvider) -> None:
    # Classic confusion attack: HS256 with a shared secret must never be accepted.
    secret = OctKey.import_key("x" * 32, parameters={"kid": "k1"})
    token = provider.sign(provider.claims(sub="a", nonce="n"), key=secret, alg="HS256")
    with pytest.raises(OidcError):
        await make_client(provider).validate_id_token(token, "n")


async def test_rejects_unsigned_token(provider: FakeOidcProvider) -> None:
    def b64(obj: object) -> str:
        return base64.urlsafe_b64encode(json.dumps(obj).encode()).rstrip(b"=").decode()

    token = f"{b64({'alg': 'none'})}.{b64(provider.claims(sub='a', nonce='n'))}."
    with pytest.raises(OidcError):
        await make_client(provider).validate_id_token(token, "n")


async def test_refetches_jwks_after_key_rotation(provider: FakeOidcProvider) -> None:
    client = make_client(provider)
    await client.validate_id_token(provider.sign(provider.claims(sub="a", nonce="n")), "n")
    provider.key = RSAKey.generate_key(2048, parameters={"kid": "k2"})
    identity = await client.validate_id_token(
        provider.sign(provider.claims(sub="b", nonce="n")), "n"
    )
    assert identity.subject == "b"


async def test_exchange_code(provider: FakeOidcProvider) -> None:
    code = provider.issue_code(sub="alice", nonce="n")
    identity = await make_client(provider).exchange_code(
        code=code, code_verifier="v" * 43, redirect_uri="https://app/cb", nonce="n"
    )
    assert identity.subject == "alice"


async def test_exchange_code_errors(provider: FakeOidcProvider) -> None:
    client = make_client(provider)
    with pytest.raises(OidcError, match="HTTP 400"):
        await client.exchange_code(code="bad", code_verifier="v", redirect_uri="x", nonce="n")
    provider.token_status = 500
    with pytest.raises(OidcError, match="HTTP 500"):
        await client.exchange_code(code="x", code_verifier="v", redirect_uri="x", nonce="n")


async def test_unreachable_provider() -> None:
    def boom(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("down", request=request)

    client = OidcClient(
        issuer=ISSUER,
        discovery_url=DISCOVERY,
        client_id=CLIENT_ID,
        client_secret=CLIENT_SECRET,
        scopes="openid",
        http=httpx.AsyncClient(transport=httpx.MockTransport(boom)),
    )
    with pytest.raises(OidcError, match="unreachable"):
        await client.metadata()


async def test_end_session_url(provider: FakeOidcProvider) -> None:
    url = await make_client(provider).end_session_url(
        id_token_hint="tok", post_logout_redirect_uri="https://app/"
    )
    assert url is not None
    assert "id_token_hint=tok" in url
