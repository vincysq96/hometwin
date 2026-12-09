"""Reading a floor-plan drawing from a picture (M8, ADR 0020): classic computer vision only.

photo or scan → the sheet found and flattened → shadows evened out → ink → small marks (text,
symbols) set aside → strokes thinned to one pixel → straight pieces (probabilistic Hough).

The output is a list of straight pieces in the flattened sheet's pixels plus the homography back
to the uploaded picture (so the web can draw the proposal over it). Turning pieces into rooms is
done by `@hometwin/editor-core` (`interpretSketch`), the same code that reads freehand drawings.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import cv2
import numpy as np
from numpy.typing import NDArray
from PIL import Image

WORK_LONG_SIDE = 1600
# A found sheet must cover this share of the picture, and less than nearly all of it.
PAPER_MIN_AREA = 0.25
PAPER_MAX_AREA = 0.97
INK_DARKNESS = 0.80  # ink = darker than 80 % of the local paper brightness
# Short, thin components at least this long (fraction of the diagonal) and this elongated are
# wall stubs, not writing.
STUB_MIN = 0.015
STUB_RATIO = 5.0
MARK_SIZE = 0.035  # components smaller than this share of the diagonal are text or symbols
AXIS_TOL_DEG = 12.0
SHORT_OFF_AXIS = 0.06  # off-axis pieces shorter than this share of the diagonal are dropped
BORDER = 0.015  # share of the short side ignored along the edges of the sheet
WORD_MAX = 0.15  # a written word or measurement is shorter than this share of the diagonal
WORD_MIN = 0.006  # ... and thicker than this (a drawn line is thinner)
KNIT = 0.008  # breaks in a line up to this share of the short side are closed

Gray = NDArray[np.uint8]


@dataclass(frozen=True, slots=True)
class DrawingReading:
    width: int
    height: int
    # (x1, y1, x2, y2) in the flattened sheet's pixels.
    segments: list[tuple[float, float, float, float]]
    # Boxes (x, y, w, h) of marks set aside: text, numbers, symbols.
    marks: list[tuple[int, int, int, int]]
    # 3x3, flattened sheet → uploaded picture pixels.
    to_picture: list[list[float]]
    paper_found: bool
    warnings: list[str] = field(default_factory=list)
    # The flattened sheet, for the optional vision model.
    sheet: Image.Image | None = None


def _gray(img: Image.Image) -> tuple[Gray, float]:
    g = np.asarray(img.convert("L"), dtype=np.uint8)
    h, w = g.shape
    k = min(1.0, WORK_LONG_SIDE / max(h, w))
    if k < 1.0:
        g = np.asarray(
            cv2.resize(g, (round(w * k), round(h * k)), interpolation=cv2.INTER_AREA), np.uint8
        )
    return g, k


def _order(pts: NDArray[np.float32]) -> NDArray[np.float32]:
    """Top-left, top-right, bottom-right, bottom-left."""
    s = pts.sum(axis=1)
    d = np.diff(pts, axis=1).ravel()
    return np.array(
        [pts[np.argmin(s)], pts[np.argmin(d)], pts[np.argmax(s)], pts[np.argmax(d)]],
        dtype=np.float32,
    )


def find_paper(gray: Gray) -> NDArray[np.float32] | None:
    """Corners of a bright four-sided sheet clearly smaller than the picture, else None."""
    h, w = gray.shape
    blur = cv2.GaussianBlur(gray, (7, 7), 0)
    _, bright = cv2.threshold(blur, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    bright = cv2.morphologyEx(bright, cv2.MORPH_CLOSE, np.ones((15, 15), np.uint8))
    contours, _ = cv2.findContours(bright, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not contours:
        return None
    c = max(contours, key=cv2.contourArea)
    share = cv2.contourArea(c) / float(w * h)
    if not PAPER_MIN_AREA <= share <= PAPER_MAX_AREA:
        return None
    hull = cv2.convexHull(c)
    approx = cv2.approxPolyDP(hull, 0.02 * cv2.arcLength(hull, True), True)
    if len(approx) != 4:
        return None
    return _order(approx.reshape(4, 2).astype(np.float32))


def flatten(gray: Gray, corners: NDArray[np.float32]) -> tuple[Gray, NDArray[np.float64]]:
    """Warps the sheet to a rectangle; returns it and the homography sheet → work picture."""
    tl, tr, br, bl = corners
    width = round(max(np.linalg.norm(tr - tl), np.linalg.norm(br - bl)))
    height = round(max(np.linalg.norm(bl - tl), np.linalg.norm(br - tr)))
    dst = np.array([[0, 0], [width - 1, 0], [width - 1, height - 1], [0, height - 1]], np.float32)
    m = cv2.getPerspectiveTransform(corners, dst)
    sheet = cv2.warpPerspective(gray, m, (width, height), flags=cv2.INTER_LINEAR)
    return sheet.astype(np.uint8), np.linalg.inv(m)


def ink_mask(gray: Gray) -> Gray:
    """Dark strokes on paper, robust to shadows and uneven light."""
    h, w = gray.shape
    k = max(15, (min(h, w) // 25) | 1)
    paper = cv2.morphologyEx(
        gray, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_RECT, (k, k))
    )
    paper = cv2.medianBlur(paper, 5)
    ratio = gray.astype(np.float32) / np.maximum(paper.astype(np.float32), 1.0)
    ink = (ratio < INK_DARKNESS).astype(np.uint8) * 255
    # The sheet's own edge (after flattening, or a scan's border) is not a wall.
    m = max(4, round(min(h, w) * BORDER))
    ink[:m, :] = 0
    ink[-m:, :] = 0
    ink[:, :m] = 0
    ink[:, -m:] = 0
    # A fine pen leaves a one-pixel line with breaks: knit it along the two axes (an opening
    # would erase it). Specks are dropped later, with the other small marks.
    n = max(5, round(min(h, w) * KNIT) | 1)
    along_x = cv2.morphologyEx(ink, cv2.MORPH_CLOSE, np.ones((1, n), np.uint8))
    along_z = cv2.morphologyEx(ink, cv2.MORPH_CLOSE, np.ones((n, 1), np.uint8))
    return np.asarray(np.maximum(along_x, along_z), np.uint8)


def split_marks(ink: Gray) -> tuple[Gray, list[tuple[int, int, int, int]]]:
    """Removes small components (letters, numbers, symbols); returns strokes and their boxes.

    A small component that is long and thin (a stub of wall between a door and a corner) stays
    a stroke: letters are compact, wall stubs are not.
    """
    h, w = ink.shape
    diag = float(np.hypot(h, w))
    limit = MARK_SIZE * diag
    stub = STUB_MIN * diag
    n, labels, stats, _ = cv2.connectedComponentsWithStats(ink, connectivity=8)
    keep = np.zeros(n, dtype=bool)
    marks: list[tuple[int, int, int, int]] = []
    for i in range(1, n):
        x, y, bw, bh, area = (int(v) for v in stats[i])
        long, short = max(bw, bh), min(bw, bh)
        small = long < limit and not (long >= stub and long >= STUB_RATIO * max(short, 1))
        # A written word, knitted into a solid bar: thick for a line and mostly ink.
        word = long < WORD_MAX * diag and short >= WORD_MIN * diag and area >= 0.35 * bw * bh
        if small or word:
            if area >= 4:
                marks.append((x, y, bw, bh))
        else:
            keep[i] = True
    strokes = (keep[labels] * 255).astype(np.uint8)
    return strokes, marks


def thin(mask: Gray) -> Gray:
    """Zhang-Suen thinning to one-pixel strokes (vectorised)."""
    img = (mask > 0).astype(np.uint8)
    img = np.pad(img, 1)
    changed = True
    while changed:
        changed = False
        for step in (0, 1):
            p2 = img[:-2, 1:-1]
            p3 = img[:-2, 2:]
            p4 = img[1:-1, 2:]
            p5 = img[2:, 2:]
            p6 = img[2:, 1:-1]
            p7 = img[2:, :-2]
            p8 = img[1:-1, :-2]
            p9 = img[:-2, :-2]
            c = img[1:-1, 1:-1]
            nb = [p2, p3, p4, p5, p6, p7, p8, p9]
            b = sum(x.astype(np.int16) for x in nb)
            seq = [*nb, p2]
            a = sum(((seq[i] == 0) & (seq[i + 1] == 1)).astype(np.int16) for i in range(8))
            if step == 0:
                cond = (p2 * p4 * p6 == 0) & (p4 * p6 * p8 == 0)
            else:
                cond = (p2 * p4 * p8 == 0) & (p2 * p6 * p8 == 0)
            remove = (c == 1) & (b >= 2) & (b <= 6) & (a == 1) & cond
            if remove.any():
                img[1:-1, 1:-1][remove] = 0
                changed = True
    return (img[1:-1, 1:-1] * 255).astype(np.uint8)


def _angle(seg: tuple[float, float, float, float]) -> float:
    x1, y1, x2, y2 = seg
    return float(np.degrees(np.arctan2(y2 - y1, x2 - x1)))


def dominant_angle(segs: list[tuple[float, float, float, float]]) -> float:
    """Main direction modulo 90° (degrees), long pieces weighing most."""
    if not segs:
        return 0.0
    a = np.radians([_angle(s) for s in segs]) * 4
    w = np.array([np.hypot(s[2] - s[0], s[3] - s[1]) ** 2 for s in segs])
    return float(np.degrees(np.arctan2((w * np.sin(a)).sum(), (w * np.cos(a)).sum()) / 4))


def straight_pieces(skeleton: Gray) -> list[tuple[float, float, float, float]]:
    h, w = skeleton.shape
    diag = float(np.hypot(h, w))
    lines = cv2.HoughLinesP(
        skeleton,
        rho=1,
        theta=np.pi / 360,
        threshold=max(12, int(diag * 0.01)),
        minLineLength=max(8.0, diag * 0.015),
        maxLineGap=max(3.0, diag * 0.012),
    )
    if lines is None:
        return []
    segs = [tuple(float(v) for v in ln) for ln in np.asarray(lines).reshape(-1, 4)]
    main = dominant_angle(segs)  # type: ignore[arg-type]
    out: list[tuple[float, float, float, float]] = []
    for s in segs:
        off = (_angle(s) - main) % 90.0  # type: ignore[arg-type]
        off = min(off, 90.0 - off)
        length = float(np.hypot(s[2] - s[0], s[3] - s[1]))
        # Door arcs and handwriting leftovers: short pieces off the main directions.
        if off > AXIS_TOL_DEG and length < SHORT_OFF_AXIS * diag:
            continue
        out.append(s)  # type: ignore[arg-type]
    return out


def read_drawing(img: Image.Image) -> DrawingReading:
    gray, k = _gray(img)
    corners = find_paper(gray)
    warnings: list[str] = []
    if corners is not None:
        sheet, to_work = flatten(gray, corners)
    else:
        sheet, to_work = gray, np.eye(3)
    # work picture → uploaded picture: undo the resize.
    to_picture = np.diag([1 / k, 1 / k, 1.0]) @ to_work
    strokes, marks = split_marks(ink_mask(sheet))
    segments = straight_pieces(thin(strokes))
    if len(segments) < 3:
        warnings.append("few-lines")
    return DrawingReading(
        width=int(sheet.shape[1]),
        height=int(sheet.shape[0]),
        segments=[tuple(round(v, 1) for v in s) for s in segments],  # type: ignore[misc]
        marks=marks,
        to_picture=[[float(v) for v in row] for row in to_picture],
        paper_found=corners is not None,
        warnings=warnings,
        sheet=Image.fromarray(sheet),
    )
