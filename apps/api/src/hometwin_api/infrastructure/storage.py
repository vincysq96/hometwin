"""S3-compatible object storage adapter (SeaweedFS locally, any S3 in production)."""

from __future__ import annotations

import asyncio
from typing import TYPE_CHECKING

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

if TYPE_CHECKING:
    from types_boto3_s3 import S3Client


class ObjectStorage:
    def __init__(
        self,
        *,
        endpoint_url: str,
        public_endpoint_url: str,
        region: str,
        access_key_id: str,
        secret_access_key: str,
        bucket: str,
        presign_ttl_seconds: int,
    ) -> None:
        cfg = Config(
            signature_version="s3v4", s3={"addressing_style": "path"}, retries={"max_attempts": 3}
        )
        common = {
            "region_name": region,
            "aws_access_key_id": access_key_id,
            "aws_secret_access_key": secret_access_key,
            "config": cfg,
        }
        self._client: S3Client = boto3.client("s3", endpoint_url=endpoint_url, **common)  # type: ignore[call-overload]
        # Presigned URLs are signed for the host the *browser* uses.
        self._public: S3Client = boto3.client("s3", endpoint_url=public_endpoint_url, **common)  # type: ignore[call-overload]
        self._bucket = bucket
        self._ttl = presign_ttl_seconds

    async def ping(self) -> bool:
        try:
            await asyncio.to_thread(self._client.head_bucket, Bucket=self._bucket)
        except (BotoCoreError, ClientError):
            return False
        return True

    def presign_get(self, key: str) -> str:
        return self._public.generate_presigned_url(
            "get_object", Params={"Bucket": self._bucket, "Key": key}, ExpiresIn=self._ttl
        )
