"""Synthetic hand-drawn floor plans with exact ground truth (M8, ADR 0020).

A random flat (a rectangle split into rooms, sometimes with a notch so it is L-shaped) is drawn
the way people sketch: wobbly strokes, corners that stop short or run past each other, breaks for
the doors (sometimes with the door swing), room names and one or two measurements written by
hand, then optionally photographed: sheet on a table, perspective, uneven light, blur, JPEG.

Deterministic (seeded). Ground truth is in metres, plan axes: x to the right, z down the sheet.

Usage: python generate.py [--count 48] [--seed 23] [--out out] [--read]

Splits used by the evaluation (targets are fixed on dev before held-out is generated):
  dev:      --seed 23 --count 40 --out out/dev --read
  held-out: --seed 71 --count 40 --out out/heldout --read
With --read, the worker's classic reading (`plan/drawing.py`) of each picture is saved next to
it as `sNN.reading.json`; `packages/editor-core/eval/sketch.eval.ts` scores the interpretation.
"""

from __future__ import annotations

import argparse
import io
import itertools
import json
import math
import random
from dataclasses import asdict, dataclass, field
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = Path(__file__).resolve().parent
NAMES = {
    "it": ["Soggiorno", "Cucina", "Camera", "Bagno", "Studio", "Ingresso", "Ripostiglio"],
    "en": ["Living", "Kitchen", "Bedroom", "Bath", "Office", "Hall", "Storage"],
}

Rect = tuple[float, float, float, float]  # x0, z0, x1, z1 in metres


@dataclass
class Truth:
    """Ground truth of one sketch."""

    rooms: list[dict[str, object]] = field(default_factory=list)  # name, outline [[x, z]]
    doors: list[list[float]] = field(default_factory=list)  # centre [x, z] in metres
    width: float = 0.0
    depth: float = 0.0
    px_per_m: float = 0.0
    origin_px: list[float] = field(default_factory=list)
    photo: bool = False
    labelled_dimension: bool = False


def split_rooms(rng: random.Random, rect: Rect, n: int) -> list[Rect]:
    """Guillotine split of a rectangle into n rooms no thinner than 1.6 m."""
    rooms = [rect]
    while len(rooms) < n:
        rooms.sort(key=lambda r: (r[2] - r[0]) * (r[3] - r[1]), reverse=True)
        x0, z0, x1, z1 = rooms.pop(0)
        w, d = x1 - x0, z1 - z0
        vertical = w >= d if rng.random() < 0.8 else w < d
        span = w if vertical else d
        if span < 3.4:
            rooms.append((x0, z0, x1, z1))
            break
        cut = round(rng.uniform(1.6, span - 1.6) * 10) / 10
        if vertical:
            rooms += [(x0, z0, x0 + cut, z1), (x0 + cut, z0, x1, z1)]
        else:
            rooms += [(x0, z0, x1, z0 + cut), (x0, z0 + cut, x1, z1)]
    return rooms


def shared_edges(rooms: list[Rect]) -> list[tuple[tuple[float, float], tuple[float, float]]]:
    """Wall pieces shared by two rooms (where interior doors can go)."""
    out = []
    for i, a in enumerate(rooms):
        for b in rooms[i + 1 :]:
            for ax, bx in ((a[2], b[0]), (b[2], a[0])):
                if abs(ax - bx) < 1e-6:
                    z0, z1 = max(a[1], b[1]), min(a[3], b[3])
                    if z1 - z0 > 1.2:
                        out.append(((ax, z0), (ax, z1)))
            for az, bz in ((a[3], b[1]), (b[3], a[1])):
                if abs(az - bz) < 1e-6:
                    x0, x1 = max(a[0], b[0]), min(a[2], b[2])
                    if x1 - x0 > 1.2:
                        out.append(((x0, az), (x1, az)))
    return out


def wobbly(rng: random.Random, a: tuple[float, float], b: tuple[float, float], amp: float):
    """Points of a hand-drawn stroke from a to b (pixels)."""
    n = max(8, int(math.hypot(b[0] - a[0], b[1] - a[1]) / 6))
    phase, freq = rng.uniform(0, 6.3), rng.uniform(0.6, 1.6)
    nx, ny = -(b[1] - a[1]), b[0] - a[0]
    ln = math.hypot(nx, ny) or 1.0
    nx, ny = nx / ln, ny / ln
    pts = []
    for i in range(n + 1):
        t = i / n
        off = amp * math.sin(phase + t * math.pi * freq) + rng.gauss(0, amp * 0.15)
        pts.append((a[0] + (b[0] - a[0]) * t + nx * off, a[1] + (b[1] - a[1]) * t + ny * off))
    return pts


def _font(size: int) -> ImageFont.ImageFont | ImageFont.FreeTypeFont:
    try:
        return ImageFont.load_default(size=size)
    except (OSError, TypeError):  # pragma: no cover - Pillow without FreeType
        return ImageFont.load_default()


def draw_sketch(  # noqa: PLR0912, PLR0915 - one recipe, read top to bottom
    rng: random.Random, *, photo: bool | None = None
) -> tuple[Image.Image, Truth]:
    w = round(rng.uniform(6.0, 12.0) * 10) / 10
    d = round(rng.uniform(5.0, 9.0) * 10) / 10
    rooms = split_rooms(rng, (0.0, 0.0, w, d), rng.randint(2, 6))
    # Sometimes drop a corner room to make an L-shaped flat (when it is not the only big one).
    corner = [r for r in rooms if (r[0] == 0 or r[2] == w) and (r[1] == 0 or r[3] == d)]
    if len(rooms) >= 4 and rng.random() < 0.35 and corner:
        rooms.remove(rng.choice(corner))

    sheet_w, sheet_h = 1400, 1000
    ppm = min((sheet_w - 260) / w, (sheet_h - 260) / d)
    ox = (sheet_w - w * ppm) / 2 + rng.uniform(-40, 40)
    oz = (sheet_h - d * ppm) / 2 + rng.uniform(-30, 30)
    px = lambda x, z: (ox + x * ppm, oz + z * ppm)  # noqa: E731

    img = Image.new("L", (sheet_w, sheet_h), 245)
    g = ImageDraw.Draw(img)
    ink = rng.randint(20, 70)
    stroke = rng.randint(2, 4)
    amp = rng.uniform(0.5, 2.5)
    lang = rng.choice(["it", "en"])

    # Every room side once (shared sides drawn once), with door breaks on some shared sides.
    doors: list[tuple[tuple[float, float], float, bool]] = []  # centre, width, vertical
    for (x0, z0), (x1, z1) in shared_edges(rooms):
        if rng.random() < 0.75:
            vertical = abs(x0 - x1) < 1e-6
            span = (z1 - z0) if vertical else (x1 - x0)
            c = rng.uniform(0.6, span - 0.6)
            centre = (x0, z0 + c) if vertical else (x0 + c, z0)
            doors.append((centre, rng.choice([0.8, 0.8, 0.9]), vertical))
    sides: set[tuple[float, float, float, float]] = set()
    for x0, z0, x1, z1 in rooms:
        for a, b in (
            ((x0, z0), (x1, z0)),
            ((x1, z0), (x1, z1)),
            ((x0, z1), (x1, z1)),
            ((x0, z0), (x0, z1)),
        ):
            sides.add((*a, *b))
    # Split sides at every other room corner lying on them (so shared walls are drawn once).
    corners = {
        (x, z) for r in rooms for x, z in ((r[0], r[1]), (r[2], r[1]), (r[2], r[3]), (r[0], r[3]))
    }
    pieces: set[tuple[float, float, float, float]] = set()
    for ax, az, bx, bz in sides:
        length = math.hypot(bx - ax, bz - az)
        cuts = {0.0, 1.0}
        for cx, cz in corners:
            t = ((cx - ax) * (bx - ax) + (cz - az) * (bz - az)) / (length * length)
            off = abs((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / length
            if off < 1e-6 and 1e-6 < t < 1 - 1e-6:
                cuts.add(t)
        ts = sorted(cuts)
        for t0, t1 in itertools.pairwise(ts):
            p0 = (ax + (bx - ax) * t0, az + (bz - az) * t0)
            p1 = (ax + (bx - ax) * t1, az + (bz - az) * t1)
            pieces.add((round(p0[0], 4), round(p0[1], 4), round(p1[0], 4), round(p1[1], 4)))
    for ax, az, bx, bz in sorted(pieces):
        vertical = abs(ax - bx) < 1e-6
        runs = [((ax, az), (bx, bz))]
        for (cx, cz), dw, dv in doors:
            if dv != vertical:
                continue
            new = []
            for (sx, sz), (ex, ez) in runs:
                if vertical:
                    on = abs(cx - sx) < 1e-6 and min(sz, ez) < cz < max(sz, ez)
                else:
                    on = abs(cz - sz) < 1e-6 and min(sx, ex) < cx < max(sx, ex)
                if not on:
                    new.append(((sx, sz), (ex, ez)))
                    continue
                if vertical:
                    new += [((sx, sz), (sx, cz - dw / 2)), ((sx, cz + dw / 2), (ex, ez))]
                else:
                    new += [((sx, sz), (cx - dw / 2, sz)), ((cx + dw / 2, sz), (ex, ez))]
            runs = new
        for (sx, sz), (ex, ez) in runs:
            a, b = px(sx, sz), px(ex, ez)
            # Hands miss corners: stop short or run past by up to ~1.2 % of the sheet.
            ln = math.hypot(b[0] - a[0], b[1] - a[1]) or 1.0
            ux, uz = (b[0] - a[0]) / ln, (b[1] - a[1]) / ln
            e0, e1 = rng.uniform(-14, 12), rng.uniform(-14, 12)
            a = (a[0] - ux * e0, a[1] - uz * e0)
            b = (b[0] + ux * e1, b[1] + uz * e1)
            g.line(wobbly(rng, a, b, amp), fill=ink, width=stroke, joint="curve")
    swing = rng.random() < 0.5
    for (cx, cz), dw, vertical in doors:
        if swing:
            hx, hz = px(cx - (0 if vertical else dw / 2), cz - (dw / 2 if vertical else 0))
            r = dw * ppm
            g.arc((hx - r, hz - r, hx + r, hz + r), 0, 90, fill=ink, width=max(1, stroke - 1))
    names = NAMES[lang][:]
    rng.shuffle(names)
    font = _font(rng.randint(26, 34))
    truth_rooms = []
    for i, (x0, z0, x1, z1) in enumerate(rooms):
        name = names[i % len(names)]
        cx, cz = px((x0 + x1) / 2, (z0 + z1) / 2)
        g.text(
            (cx + rng.uniform(-20, 20), cz + rng.uniform(-15, 15)),
            name,
            fill=ink,
            font=font,
            anchor="mm",
        )
        truth_rooms.append({"name": name, "outline": [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]})
    labelled = rng.random() < 0.7
    if labelled:
        top = min(r[1] for r in rooms)
        run = [r for r in rooms if r[1] == top]
        x0, x1 = min(r[0] for r in run), max(r[2] for r in run)
        text = f"{x1 - x0:.2f}".replace(".", "," if lang == "it" else ".")
        tx, tz = px((x0 + x1) / 2, top)
        g.text((tx, tz - 34), text, fill=ink, font=font, anchor="mm")
    truth = Truth(
        rooms=truth_rooms,
        doors=[[c[0], c[1]] for c, _, _ in doors],
        width=w,
        depth=d,
        px_per_m=ppm,
        origin_px=[ox, oz],
        labelled_dimension=labelled,
    )
    photo = rng.random() < 0.5 if photo is None else photo
    if photo:
        img = photograph(rng, img)
        truth.photo = True
    return img.convert("RGB"), truth


def photograph(rng: random.Random, sheet: Image.Image) -> Image.Image:
    """The sheet on a darker table, seen at an angle, with uneven light, blur and JPEG."""
    import cv2

    sw, sh = sheet.size
    W, H = 1600, 1200  # noqa: N806 - picture size, as in the formulas
    margin = rng.uniform(0.08, 0.16)
    jitter = lambda: rng.uniform(-0.05, 0.05) * W  # noqa: E731
    dst = np.array(
        [
            [W * margin + jitter(), H * margin + jitter()],
            [W * (1 - margin) + jitter(), H * margin + jitter()],
            [W * (1 - margin) + jitter(), H * (1 - margin) + jitter()],
            [W * margin + jitter(), H * (1 - margin) + jitter()],
        ],
        np.float32,
    )
    src = np.array([[0, 0], [sw - 1, 0], [sw - 1, sh - 1], [0, sh - 1]], np.float32)
    m = cv2.getPerspectiveTransform(src, dst)
    table = np.full((H, W), rng.randint(60, 110), np.uint8)
    noise = np.random.default_rng(rng.randint(0, 2**31)).normal(0, 6, (H, W))
    table = np.clip(table + noise, 0, 255).astype(np.uint8)
    warped = cv2.warpPerspective(np.asarray(sheet), m, (W, H), borderValue=0)
    mask = cv2.warpPerspective(np.full((sh, sw), 255, np.uint8), m, (W, H), borderValue=0)
    out = np.where(mask > 0, warped, table).astype(np.float32)
    # Light falling off across the sheet (a lamp on one side, a soft shadow).
    yy, xx = np.mgrid[0:H, 0:W]
    ang = rng.uniform(0, 2 * math.pi)
    grad = 1 - rng.uniform(0.15, 0.4) * ((np.cos(ang) * xx / W + np.sin(ang) * yy / H) + 1) / 2
    out = np.clip(out * grad, 0, 255).astype(np.uint8)
    img = Image.fromarray(out).filter(ImageFilter.GaussianBlur(rng.uniform(0.4, 1.1)))
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=rng.randint(70, 90))
    return Image.open(io.BytesIO(buf.getvalue()))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--count", type=int, default=48)
    ap.add_argument("--seed", type=int, default=23)
    ap.add_argument("--out", type=Path, default=HERE / "out")
    ap.add_argument("--read", action="store_true", help="also save the worker's reading")
    args = ap.parse_args()
    if args.read:
        from hometwin_worker.plan.drawing import read_drawing
        from hometwin_worker.plan.job import _result
    args.out.mkdir(parents=True, exist_ok=True)
    index = []
    for i in range(args.count):
        rng = random.Random(args.seed * 1000 + i)
        img, truth = draw_sketch(rng)
        name = f"s{i:02d}"
        img.save(args.out / f"{name}.jpg", quality=92)
        (args.out / f"{name}.json").write_text(json.dumps(asdict(truth), indent=1))
        if args.read:
            reading = _result(read_drawing(Image.open(args.out / f"{name}.jpg")))
            (args.out / f"{name}.reading.json").write_text(json.dumps(reading))
        index.append(name)
    (args.out / "index.json").write_text(json.dumps(index))
    print(f"{len(index)} sketches -> {args.out}")


if __name__ == "__main__":
    main()
