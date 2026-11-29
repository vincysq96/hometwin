"""S3-compatible object storage adapter (SeaweedFS locally, any S3 in production)."""

from __future__ import annotations

import asyncio
from collections.abc import Sequence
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

    async def put(self, key: str, data: bytes, content_type: str) -> None:
        await asyncio.to_thread(
            self._client.put_object,
            Bucket=self._bucket,
            Key=key,
            Body=data,
            ContentType=content_type,
            CacheControl="private, max-age=300",
        )

    async def delete_many(self, keys: Sequence[str]) -> None:
        for i in range(0, len(keys), 1000):  # S3 DeleteObjects limit
            batch = [{"Key": k} for k in keys[i : i + 1000]]
            if batch:
                await asyncio.to_thread(
                    self._client.delete_objects,
                    Bucket=self._bucket,
                    Delete={"Objects": batch, "Quiet": True},  # type: ignore[typeddict-item]
                )

    async def get(self, key: str) -> bytes:
        resp = await asyncio.to_thread(self._client.get_object, Bucket=self._bucket, Key=key)
        body: bytes = await asyncio.to_thread(resp["Body"].read)
        return body

    def presign_get(self, key: str) -> str:
        return self._public.generate_presigned_url(
            "get_object", Params={"Bucket": self._bucket, "Key": key}, ExpiresIn=self._ttl
        )
