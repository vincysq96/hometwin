# 0004 — Authentication: OIDC with a Backend-for-Frontend and server-side sessions

- Status: accepted
- Date: 2026-11-28

## Context

Photos of a home are sensitive. The brief requires OIDC (Keycloak for dev/self-hosting), secure
cookies and CSRF protection.

## Considered options

1. **BFF**: the API is a confidential OIDC client (Authorization Code + PKCE). The browser only gets
   an opaque, HttpOnly session cookie; tokens stay server-side.
2. SPA public client (oidc-client-ts) holding access tokens in JS memory, Bearer to the API.
3. Reverse-proxy auth (oauth2-proxy) in front of everything.

## Decision outcome

Option 1, as recommended by the IETF *OAuth 2.0 for Browser-Based Applications* BCP: no token is
ever reachable by injected JavaScript.

- Flow: `/api/auth/login` → state, nonce, PKCE S256 stored one-time in Valkey (10 min) →
  provider → `/api/auth/callback` → code exchange with client secret + verifier → id_token
  validated (signature with JWKS and alg allow-list RS256/PS256/ES256, `iss`, `aud`, `azp`, `exp`,
  `iat`, `nonce`) → local user provisioned (issuer + subject only) → session created.
- Cookie `__Host-hometwin_session`: `Secure; HttpOnly; SameSite=Lax; Path=/`, opaque 256-bit id;
  Valkey stores it under its SHA-256. Absolute (8 h) and idle (1 h) timeouts.
- CSRF: synchroniser token bound to the session, returned by `/api/auth/session`, required as
  `X-CSRF-Token` on every unsafe method (constant-time compare) + `Origin` allow-list check +
  SameSite=Lax.
- Open redirects: `returnTo` must be a same-origin relative path.
- The RP is ~200 lines on httpx + joserfc instead of a framework integration, so each check is
  explicit and covered by tests against an in-process provider with real RSA keys (forged keys,
  `alg: none`, HS256 confusion, wrong nonce/aud/iss, expiry, key rotation).
- Web and API share one origin (Vite proxy in dev, Caddy in production): no CORS needed.

### Consequences

- Keycloak is replaceable by any compliant OIDC provider (config only).
- The demo dev realm is imported from `infra/keycloak/hometwin-realm.json` with secrets from `.env`.
- Production Keycloak hardening (TLS, non-dev mode, admin isolation) is out of M0 scope.
