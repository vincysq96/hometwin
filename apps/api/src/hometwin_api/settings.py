"""Runtime configuration from environment variables (12-factor). No secrets in code."""

from __future__ import annotations

from functools import lru_cache
from typing import Literal

from pydantic import AnyHttpUrl, Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="HOMETWIN_", extra="ignore")

    environment: Literal["development", "test", "production"] = "production"
    log_level: str = "INFO"

    # Public origin of the web app (used for redirects, CORS and Origin checks).
    public_web_origin: AnyHttpUrl = AnyHttpUrl("http://localhost:5173")
    # Extra origins allowed for CORS (comma separated). Empty by default: same-origin only.
    cors_allowed_origins: list[str] = Field(default_factory=list)

    # Required: no defaults for connection strings, the service fails fast if they are missing.
    database_url: SecretStr
    redis_url: SecretStr

    # OIDC (BFF): the API is a confidential client.
    oidc_issuer: str = "http://localhost:8080/realms/hometwin"
    # Where the API fetches discovery from (may be an internal hostname in docker networks).
    oidc_discovery_url: str = (
        "http://localhost:8080/realms/hometwin/.well-known/openid-configuration"
    )
    oidc_client_id: str = "hometwin-web"
    oidc_client_secret: SecretStr = SecretStr("")
    oidc_scopes: str = "openid profile"
    oidc_redirect_path: str = "/api/auth/callback"
    oidc_post_logout_path: str = "/"

    session_cookie_name: str = "__Host-hometwin_session"
    session_ttl_seconds: int = Field(default=8 * 3600, ge=300)
    session_idle_seconds: int = Field(default=3600, ge=60)

    # Rate limiting (fixed window, per client address).
    rate_limit_per_minute: int = Field(default=300, ge=1)
    rate_limit_auth_per_minute: int = Field(default=20, ge=1)

    # S3-compatible object storage.
    s3_endpoint_url: str = "http://localhost:8333"
    s3_public_endpoint_url: str = "http://localhost:8333"
    s3_region: str = "us-east-1"
    s3_access_key_id: SecretStr = SecretStr("")
    s3_secret_access_key: SecretStr = SecretStr("")
    s3_bucket: str = "hometwin"
    s3_presign_ttl_seconds: int = Field(default=300, ge=30, le=3600)

    # Largest accepted request body (scene documents are the biggest JSON payloads).
    max_body_bytes: int = Field(default=2 * 1024 * 1024, ge=1024)
    # Photo uploads (multipart) get their own, larger limit.
    max_upload_bytes: int = Field(default=16 * 1024 * 1024, ge=1024)
    # Optional ClamAV (clamd) scanning of uploads; disabled when empty.
    clamav_host: str = ""
    clamav_port: int = 3310

    # Send HSTS only when served over HTTPS.
    hsts_enabled: bool = False

    otel_enabled: bool = False

    # Optional vision model for floor-plan drawings (M8, ADR 0020). Off by default; the worker
    # holds the credential, the API only tells the web whether the option exists.
    plan_model: Literal["off", "anthropic"] = "off"

    @field_validator("cors_allowed_origins", mode="before")
    @classmethod
    def _split_origins(cls, value: object) -> object:
        if isinstance(value, str):
            return [v.strip() for v in value.split(",") if v.strip()]
        return value

    @property
    def web_origin(self) -> str:
        return str(self.public_web_origin).rstrip("/")

    @property
    def redirect_uri(self) -> str:
        return f"{self.web_origin}{self.oidc_redirect_path}"

    @property
    def allowed_origins(self) -> set[str]:
        return {self.web_origin, *(o.rstrip("/") for o in self.cors_allowed_origins)}


@lru_cache
def get_settings() -> Settings:
    return Settings()  # values come from the environment
