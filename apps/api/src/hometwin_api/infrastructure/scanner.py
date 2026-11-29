"""Optional malware scanning of uploads via clamd (INSTREAM protocol over TCP)."""

from __future__ import annotations

import asyncio
import struct
from typing import Protocol


class ScanError(Exception):
    """The scanner could not give a verdict (fail closed: the upload is refused)."""


class MalwareScanner(Protocol):
    async def is_clean(self, data: bytes) -> bool: ...


class NoopScanner:
    """Default when no ClamAV is configured. Uploads are re-encoded anyway (see images.py)."""

    async def is_clean(self, data: bytes) -> bool:
        return True


class ClamdScanner:
    CHUNK = 64 * 1024

    def __init__(self, host: str, port: int = 3310, timeout: float = 15.0) -> None:
        self._host, self._port, self._timeout = host, port, timeout

    async def is_clean(self, data: bytes) -> bool:
        try:
            reader, writer = await asyncio.wait_for(
                asyncio.open_connection(self._host, self._port), self._timeout
            )
        except (OSError, TimeoutError) as exc:
            raise ScanError("ClamAV unreachable") from exc
        try:
            writer.write(b"zINSTREAM\0")
            for i in range(0, len(data), self.CHUNK):
                chunk = data[i : i + self.CHUNK]
                writer.write(struct.pack("!I", len(chunk)) + chunk)
            writer.write(struct.pack("!I", 0))
            await writer.drain()
            reply = await asyncio.wait_for(reader.read(4096), self._timeout)
        except (OSError, TimeoutError) as exc:
            raise ScanError("ClamAV scan failed") from exc
        finally:
            writer.close()
        text = reply.rstrip(b"\0").decode("utf-8", "replace")
        if text.endswith("OK"):
            return True
        if text.endswith("FOUND"):
            return False
        raise ScanError(f"Unexpected ClamAV reply: {text[:80]}")
