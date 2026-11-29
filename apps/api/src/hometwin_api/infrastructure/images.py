"""Untrusted image ingestion: verify, normalise, strip metadata, measure quality.

Security model (threat model T4/I3): the uploaded bytes never reach storage. Only a freshly encoded
JPEG produced by Pillow from decoded pixels is stored, so EXIF (GPS, device ids), XMP, ICC
payloads, trailing data and polyglot tricks are all dropped. The only metadata kept is the 35 mm
equivalent focal length, a number needed by the geometry stage.
"""

from __future__ import annotations

import io
import warnings
from dataclasses import dataclass
from typing import TYPE_CHECKING, Literal

from PIL import Image, ImageFilter, ImageOps, ImageStat, UnidentifiedImageError

if TYPE_CHECKING:
    from hometwin_api.application.photos import ProcessedPhoto

MAX_PIXELS = 40_000_000  # decompression-bomb guard (larger than any phone sensor in 2026)
MAX_LONG_SIDE = 2048  # stored resolution; enough for layout estimation
MIN_SHORT_SIDE = 480
JPEG_QUALITY = 88

Format = Literal["jpeg", "png", "webp"]
QualityIssue = Literal["too_dark", "too_bright", "blurry", "low_resolution"]

_MAGIC: list[tuple[bytes, int, Format]] = [
    (b"\xff\xd8\xff", 0, "jpeg"),
    (b"\x89PNG\r\n\x1a\n", 0, "png"),
    (b"WEBP", 8, "webp"),  # RIFF....WEBP
]
_PIL_FORMAT: dict[Format, str] = {"jpeg": "JPEG", "png": "PNG", "webp": "WEBP"}

# Thresholds calibrated on the synthetic dataset and typical phone photos (documented in M2 report).
DARK_MEAN = 45
BRIGHT_MEAN = 215
CLIPPED_FRACTION = 0.35
BLUR_VARIANCE = 60.0

_EXIF_FOCAL_35MM = 0xA405
_EXIF_IFD = 0x8769


class ImageRejected(ValueError):
    """The upload is not an acceptable image. `code` is stable for clients and tests."""

    def __init__(self, code: str, detail: str) -> None:
        super().__init__(detail)
        self.code = code
        self.detail = detail


@dataclass(frozen=True, slots=True)
class Quality:
    mean_luminance: float
    clipped_dark: float
    clipped_bright: float
    sharpness: float
    issues: tuple[QualityIssue, ...]


@dataclass(frozen=True, slots=True)
class ProcessedImage:
    jpeg: bytes
    width: int
    height: int
    focal_35mm: float | None
    quality: Quality


def sniff_format(data: bytes) -> Format:
    for magic, offset, fmt in _MAGIC:
        if data[offset : offset + len(magic)] == magic:
            if fmt == "webp" and data[:4] != b"RIFF":
                continue
            return fmt
    raise ImageRejected("unsupported-type", "Only JPEG, PNG and WebP photos are accepted")


def _focal_35mm(img: Image.Image) -> float | None:
    try:
        value = img.getexif().get_ifd(_EXIF_IFD).get(_EXIF_FOCAL_35MM)
    except Exception:  # noqa: BLE001 - malformed EXIF is simply ignored
        return None
    if isinstance(value, int | float) and 8 <= float(value) <= 300:
        return float(value)
    return None


def assess_quality(img: Image.Image) -> Quality:
    gray = img.convert("L")
    gray.thumbnail((512, 512))
    stat = ImageStat.Stat(gray)
    hist = gray.histogram()
    total = max(1, sum(hist))
    clipped_dark = sum(hist[:8]) / total
    clipped_bright = sum(hist[248:]) / total
    edges = gray.filter(ImageFilter.FIND_EDGES)
    # The filter produces artefacts on the 1-pixel border: measure the interior only.
    w, h = edges.size
    edges = edges.crop((2, 2, max(3, w - 2), max(3, h - 2)))
    sharpness = float(ImageStat.Stat(edges).var[0])
    mean = float(stat.mean[0])
    issues: list[QualityIssue] = []
    if mean < DARK_MEAN or clipped_dark > CLIPPED_FRACTION:
        issues.append("too_dark")
    if mean > BRIGHT_MEAN or clipped_bright > CLIPPED_FRACTION:
        issues.append("too_bright")
    if sharpness < BLUR_VARIANCE:
        issues.append("blurry")
    if min(img.size) < MIN_SHORT_SIDE:
        issues.append("low_resolution")
    return Quality(
        mean_luminance=round(mean, 1),
        clipped_dark=round(clipped_dark, 3),
        clipped_bright=round(clipped_bright, 3),
        sharpness=round(sharpness, 1),
        issues=tuple(issues),
    )


def process_image(data: bytes) -> ProcessedImage:
    """Decode an untrusted upload and return a clean JPEG plus quality metrics."""
    fmt = sniff_format(data)
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(data), formats=[_PIL_FORMAT[fmt]]) as probe:
                width, height = probe.size
                if width * height > MAX_PIXELS:
                    raise ImageRejected("too-large", "Image resolution is too large")  # noqa: TRY301
                probe.verify()  # structural check without decoding all pixels
            decoded = Image.open(io.BytesIO(data), formats=[_PIL_FORMAT[fmt]])
            decoded.load()
    except ImageRejected:
        raise
    except (Image.DecompressionBombError, Image.DecompressionBombWarning) as exc:
        raise ImageRejected("too-large", "Image resolution is too large") from exc
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError) as exc:
        raise ImageRejected("corrupt", "The file is not a valid image") from exc

    focal = _focal_35mm(decoded)
    img: Image.Image = ImageOps.exif_transpose(
        decoded
    )  # apply camera orientation before metadata is dropped
    if img.mode != "RGB":
        img = img.convert("RGB")
    img.thumbnail((MAX_LONG_SIDE, MAX_LONG_SIDE), Image.Resampling.LANCZOS)
    quality = assess_quality(img)
    out = io.BytesIO()
    # A brand-new JPEG from pixels only: no exif=, no icc_profile=, no comments.
    img.save(out, format="JPEG", quality=JPEG_QUALITY, optimize=True)
    return ProcessedImage(
        jpeg=out.getvalue(), width=img.width, height=img.height, focal_35mm=focal, quality=quality
    )


class PillowImageProcessor:
    """Adapter for the application port; maps rejections to domain errors."""

    def process(self, data: bytes) -> ProcessedPhoto:
        from hometwin_api.application.photos import ProcessedPhoto
        from hometwin_api.domain.errors import InvalidInputError

        try:
            img = process_image(data)
        except ImageRejected as exc:
            raise InvalidInputError(exc.detail, [{"code": f"image/{exc.code}"}]) from exc
        q = img.quality
        return ProcessedPhoto(
            jpeg=img.jpeg,
            width=img.width,
            height=img.height,
            focal_35mm=img.focal_35mm,
            quality={
                "meanLuminance": q.mean_luminance,
                "clippedDark": q.clipped_dark,
                "clippedBright": q.clipped_bright,
                "sharpness": q.sharpness,
                "issues": list(q.issues),
            },
        )
