"""Hostile and edge-case inputs for the image ingestion pipeline."""

import asyncio
import io
import struct
import zlib

import pytest
from PIL import Image, ImageDraw

from hometwin_api.domain.errors import InvalidInputError
from hometwin_api.infrastructure.images import (
    ImageRejected,
    PillowImageProcessor,
    process_image,
    sniff_format,
)
from hometwin_api.infrastructure.scanner import ClamdScanner, NoopScanner, ScanError


def textured(size: tuple[int, int] = (1200, 900), base: int = 128) -> Image.Image:
    """A sharp, mid-exposure test image (lines give edges)."""
    img = Image.new("RGB", size, (base, base, base))
    d = ImageDraw.Draw(img)
    for x in range(0, size[0], 40):
        d.line([(x, 0), (x, size[1])], fill=(base + 60, base - 40, base), width=3)
    for y in range(0, size[1], 40):
        d.line([(0, y), (size[0], y)], fill=(base - 50, base + 40, base), width=3)
    return img


def jpeg_with_exif(img: Image.Image, orientation: int = 1, focal: int | None = 26) -> bytes:
    exif = Image.Exif()
    exif[0x0112] = orientation
    gps = exif.get_ifd(0x8825)
    gps[2] = (45.0, 27.0, 50.0)  # latitude: must never survive ingestion
    gps[4] = (9.0, 11.0, 24.0)
    exif[0x8825] = gps
    if focal is not None:
        exif.get_ifd(0x8769)[0xA405] = focal
    out = io.BytesIO()
    img.save(out, "JPEG", exif=exif, quality=90)
    return out.getvalue()


def encode(img: Image.Image, fmt: str) -> bytes:
    out = io.BytesIO()
    img.save(out, fmt)
    return out.getvalue()


def test_metadata_is_stripped_and_focal_kept() -> None:
    result = process_image(jpeg_with_exif(textured()))
    out = Image.open(io.BytesIO(result.jpeg))
    assert len(out.getexif()) == 0
    assert b"Exif" not in result.jpeg[:4096]
    assert result.focal_35mm == 26
    assert result.quality.issues == ()


def test_orientation_is_applied_before_stripping() -> None:
    result = process_image(jpeg_with_exif(textured((1200, 900)), orientation=6))
    assert (result.width, result.height) == (900, 1200)


def test_large_images_are_downscaled() -> None:
    result = process_image(encode(textured((4000, 3000)), "PNG"))
    assert max(result.width, result.height) == 2048


@pytest.mark.parametrize("fmt", ["PNG", "WEBP"])
def test_png_and_webp_with_alpha_become_rgb_jpeg(fmt: str) -> None:
    img = textured().convert("RGBA")
    result = process_image(encode(img, fmt))
    assert Image.open(io.BytesIO(result.jpeg)).mode == "RGB"
    assert result.focal_35mm is None


def test_polyglot_payload_is_not_stored() -> None:
    payload = b"<script>alert(1)</script>PK\x03\x04evil.zip"
    result = process_image(jpeg_with_exif(textured()) + payload)
    assert payload not in result.jpeg
    assert b"<script>" not in result.jpeg


@pytest.mark.parametrize(
    ("data", "code"),
    [
        (b"GIF89a" + b"\x00" * 100, "unsupported-type"),
        (b"MZ\x90\x00 this is an exe", "unsupported-type"),
        (b"<svg xmlns='http://www.w3.org/2000/svg'/>", "unsupported-type"),
        (b"RIFF\x00\x00\x00\x00WAVEfmt ", "unsupported-type"),
        (b"", "unsupported-type"),
    ],
)
def test_wrong_types_are_rejected(data: bytes, code: str) -> None:
    with pytest.raises(ImageRejected) as exc:
        process_image(data)
    assert exc.value.code == code


def test_truncated_file_is_corrupt() -> None:
    data = jpeg_with_exif(textured())
    with pytest.raises(ImageRejected) as exc:
        process_image(data[: len(data) // 3])
    assert exc.value.code == "corrupt"


def png_header_bomb(width: int, height: int) -> bytes:
    """A tiny PNG that claims huge dimensions (decompression bomb)."""

    def chunk(kind: bytes, body: bytes) -> bytes:
        return (
            struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))
        )

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(b"\x00" * 64))
        + chunk(b"IEND", b"")
    )


def test_decompression_bomb_is_rejected_before_decoding() -> None:
    with pytest.raises(ImageRejected) as exc:
        process_image(png_header_bomb(30_000, 30_000))
    assert exc.value.code == "too-large"


def test_mismatched_magic_and_container_is_corrupt() -> None:
    # Starts like a JPEG, is really a PNG body: decoding with the sniffed format fails.
    with pytest.raises(ImageRejected) as exc:
        process_image(b"\xff\xd8\xff" + encode(textured(), "PNG"))
    assert exc.value.code == "corrupt"


@pytest.mark.parametrize(
    ("img", "issue"),
    [
        (textured(base=12), "too_dark"),
        (textured(base=245), "too_bright"),
        (Image.new("RGB", (1200, 900), (120, 120, 120)), "blurry"),
        (textured((400, 300)), "low_resolution"),
    ],
)
def test_quality_issues(img: Image.Image, issue: str) -> None:
    assert issue in process_image(encode(img, "PNG")).quality.issues


def test_sniff_webp_requires_riff() -> None:
    assert sniff_format(b"RIFF\x00\x00\x00\x00WEBPVP8 ") == "webp"
    with pytest.raises(ImageRejected):
        sniff_format(b"XXXX\x00\x00\x00\x00WEBPVP8 ")


def test_processor_adapter_maps_errors_to_domain() -> None:
    proc = PillowImageProcessor()
    ok = proc.process(jpeg_with_exif(textured()))
    assert ok.quality["issues"] == []
    with pytest.raises(InvalidInputError) as exc:
        proc.process(b"nope")
    assert exc.value.issues == [{"code": "image/unsupported-type"}]


async def _fake_clamd(reply: bytes) -> tuple[asyncio.AbstractServer, int]:
    async def handle(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        assert await reader.readexactly(10) == b"zINSTREAM\0"
        while True:
            (n,) = struct.unpack("!I", await reader.readexactly(4))
            if n == 0:
                break
            await reader.readexactly(n)
        writer.write(reply)
        await writer.drain()
        writer.close()

    server = await asyncio.start_server(handle, "127.0.0.1", 0)
    return server, server.sockets[0].getsockname()[1]


@pytest.mark.parametrize(
    ("reply", "clean"), [(b"stream: OK\0", True), (b"stream: Eicar-Signature FOUND\0", False)]
)
async def test_clamd_scanner_verdicts(reply: bytes, clean: bool) -> None:
    server, port = await _fake_clamd(reply)
    async with server:
        assert await ClamdScanner("127.0.0.1", port).is_clean(b"x" * 200_000) is clean


async def test_clamd_scanner_fails_closed() -> None:
    server, port = await _fake_clamd(b"stream: something odd\0")
    async with server:
        with pytest.raises(ScanError):
            await ClamdScanner("127.0.0.1", port).is_clean(b"x")
    with pytest.raises(ScanError):
        await ClamdScanner("127.0.0.1", 1, timeout=1).is_clean(b"x")
    assert await NoopScanner().is_clean(b"x") is True
