"""Generate the synthetic ground-truth dataset specs (M2 room layout, M3 furniture).

Deterministic (seeded). For each room: random dimensions, a camera standing near the middle at
chest height, and four photos, one towards each wall (yaw = k·90° plus noise, small pitch/roll),
as the capture guide asks users to do: ultra-wide lens (0.5x, ~13 mm equivalent), phone upright
(portrait), so that floor and ceiling are both visible even in small rooms. Some rooms get catalogue furniture against the walls to
measure the effect of occlusions. Output: specs.json consumed by render.mjs and by the evaluator.

Camera model shared with the pipeline: pinhole, principal point at the centre, focal length from
the 35 mm-equivalent value defined on the diagonal (fx = f35 · diagonal_px / 43.27).

Profiles:
- "room" (M2, default; seed 7, out/): half the rooms furnished with pieces against the walls,
  photos taken turning left. Kept bit-for-bit stable so the M2 numbers stay reproducible.
- "furniture" (M3; seed 11, out-furniture/): every room furnished, 2-4 pieces against the walls
  plus 0-2 free-standing pieces (tables, chairs, stools) away from the camera, photos taken turning
  right (clockwise), as the capture guide asks since M3.
- "home" (M10; seed 13, out-home/): kitchens, bathrooms, bedrooms and living rooms in turn,
  furnished with the M9 catalogue: kitchen runs with wall units and a hood, appliances, toilets,
  basins, showers and tubs, wardrobes, chests, TV units with a television above, rugs, lamps,
  plants and radiators; wall pieces at their mounting height. Photos turning right.

The M2 and M3 profiles read the catalogue as it is: their published specs.json files are kept,
not regenerated, since M9 added models to their categories.

Usage: python generate.py [--profile room|furniture|home] [--rooms 24] [--seed N] [--out DIR]
"""

from __future__ import annotations

import argparse
import json
import math
import random
from pathlib import Path

WIDTH, HEIGHT = 768, 1024  # portrait
F35 = 13.0  # phone ultra-wide (0.5x) camera
DIAG_35MM = 43.27

HERE = Path(__file__).resolve().parent
CATALOG = HERE.parents[3] / "apps" / "web" / "public" / "catalog" / "catalog.json"
WALL_PIECES = {"sofa", "shelf", "cabinet", "bed", "desk", "nightstand", "armchair"}
FREE_PIECES = {"coffee-table", "dining-table", "chair", "stool", "side-table"}
Box = tuple[float, float, float, float]


def intrinsics(width: int = WIDTH, height: int = HEIGHT, f35: float = F35) -> dict[str, float]:
    f = f35 * math.hypot(width, height) / DIAG_35MM
    return {"fx": f, "fy": f, "cx": width / 2, "cy": height / 2}


def furniture_for(rng: random.Random, w: float, d: float, assets: list[dict]) -> list[dict]:
    """Up to four pieces with their backs against random walls (front faces into the room)."""
    items = []
    walls = rng.sample(["north", "south", "east", "west"], k=rng.randint(0, 4))
    for wall in walls:
        a = rng.choice(assets)
        sx, sz = a["dimensions"]["x"], a["dimensions"]["z"]
        if wall in ("north", "south"):
            if sx > w - 0.4:
                continue
            x = rng.uniform(sx / 2 + 0.1, w - sx / 2 - 0.1)
            z = sz / 2 + 0.02 if wall == "north" else d - sz / 2 - 0.02
            rot = 0.0 if wall == "north" else math.pi
        else:
            if sx > d - 0.4:
                continue
            z = rng.uniform(sx / 2 + 0.1, d - sx / 2 - 0.1)
            x = sz / 2 + 0.02 if wall == "west" else w - sz / 2 - 0.02
            rot = math.pi / 2 if wall == "west" else -math.pi / 2
        items.append(
            {"assetId": a["id"], "position": [round(x, 3), 0.0, round(z, 3)], "rotationY": rot}
        )
    return items


def _overlaps(a: Box, others: list[Box]) -> bool:
    ax0, az0, ax1, az1 = a
    return any(ax0 < x1 and x0 < ax1 and az0 < z1 and z0 < az1 for x0, z0, x1, z1 in others)


def _footprint(x: float, z: float, sx: float, sz: float, rot: float, margin: float = 0.15) -> Box:
    """Axis-aligned footprint (rotations are multiples of 90 degrees here) with a margin."""
    if abs(math.sin(rot)) > 0.5:
        sx, sz = sz, sx
    return (x - sx / 2 - margin, z - sz / 2 - margin, x + sx / 2 + margin, z + sz / 2 + margin)


def _item(a: dict, x: float, z: float, rot: float, y: float = 0.0) -> dict:
    return {
        "assetId": a["id"],
        "position": [round(x, 3), round(y, 3), round(z, 3)],
        "rotationY": rot,
    }


def furniture_m3(
    rng: random.Random, w: float, d: float, cam: list[float], wall: list[dict], free: list[dict]
) -> list[dict]:
    """2-4 non-overlapping pieces against walls plus 0-2 free-standing ones (M3 profile)."""
    items: list[dict] = []
    taken: list[Box] = []
    _wall_pieces(rng, w, d, cam, wall, items, taken)
    _free_pieces(rng, w, d, cam, free, items, taken)
    return items


def _wall_pieces(
    rng: random.Random,
    w: float,
    d: float,
    cam: list[float],
    wall: list[dict],
    items: list[dict],
    taken: list[Box],
) -> None:
    camera_box = (cam[0] - 0.6, cam[2] - 0.6, cam[0] + 0.6, cam[2] + 0.6)
    for side in rng.sample(["north", "south", "east", "west"], k=rng.randint(2, 4)):
        for _ in range(6):  # a few attempts per wall
            a = rng.choice(wall)
            sx, sz = a["dimensions"]["x"], a["dimensions"]["z"]
            along = w if side in ("north", "south") else d
            if sx > along - 0.4:
                continue
            t = rng.uniform(sx / 2 + 0.1, along - sx / 2 - 0.1)
            if side == "north":
                x, z, rot = t, sz / 2 + 0.02, 0.0
            elif side == "south":
                x, z, rot = t, d - sz / 2 - 0.02, math.pi
            elif side == "west":
                x, z, rot = sz / 2 + 0.02, t, math.pi / 2
            else:
                x, z, rot = w - sz / 2 - 0.02, t, -math.pi / 2
            fp = _footprint(x, z, sx, sz, rot)
            if _overlaps(fp, taken) or _overlaps(fp, [camera_box]):
                continue
            taken.append(fp)
            items.append(_item(a, x, z, rot))
            break


def _free_pieces(
    rng: random.Random,
    w: float,
    d: float,
    cam: list[float],
    free: list[dict],
    items: list[dict],
    taken: list[Box],
) -> None:
    for _ in range(rng.randint(0, 2)):
        for _ in range(10):
            a = rng.choice(free)
            sx, sz = a["dimensions"]["x"], a["dimensions"]["z"]
            rot = rng.choice([0.0, math.pi / 2, math.pi, -math.pi / 2])
            x, z = rng.uniform(0.5, w - 0.5), rng.uniform(0.5, d - 0.5)
            fp = _footprint(x, z, sx, sz, rot)
            if fp[0] < 0 or fp[1] < 0 or fp[2] > w or fp[3] > d:
                continue
            if math.hypot(x - cam[0], z - cam[2]) < 0.9 + max(sx, sz) / 2:
                continue
            if _overlaps(fp, taken):
                continue
            taken.append(fp)
            items.append(_item(a, x, z, rot))
            break


def generate_furniture(rooms: int, seed: int) -> dict:
    """M3 profile: every room furnished, photos turning right (clockwise seen from above)."""
    rng = random.Random(seed)
    assets = json.loads(CATALOG.read_text("utf8"))["assets"]
    category = {a["id"]: a["category"] for a in assets}
    wall = [a for a in assets if a["category"] in WALL_PIECES]
    free = [a for a in assets if a["category"] in FREE_PIECES]
    k = intrinsics()
    fov_y = math.degrees(2 * math.atan(HEIGHT / 2 / k["fy"]))
    out_rooms = []
    for i in range(rooms):
        w, d, h = rng.uniform(3.0, 6.5), rng.uniform(3.0, 6.5), rng.uniform(2.4, 3.2)
        cam = [
            w / 2 + rng.uniform(-0.15, 0.15) * w,
            rng.uniform(1.3, 1.7),
            d / 2 + rng.uniform(-0.15, 0.15) * d,
        ]
        furniture = furniture_m3(rng, w, d, cam, wall, free)
        base = rng.uniform(-0.1, 0.1)
        photos = []
        for j in range(4):  # three.js yaw: 0 faces north (-Z); negative yaw turns right (east)
            photos.append(
                {
                    "id": f"f{i:02d}-p{j}",
                    "seed": rng.randrange(2**31),
                    "width": WIDTH,
                    "height": HEIGHT,
                    "room": {"w": round(w, 3), "d": round(d, 3), "h": round(h, 3)},
                    "camera": {
                        "position": [round(c, 3) for c in cam],
                        "yaw": round(base - j * math.pi / 2 + math.radians(rng.uniform(-8, 8)), 4),
                        "pitch": round(math.radians(rng.uniform(-6, 6)), 4),
                        "roll": round(math.radians(rng.uniform(-2, 2)), 4),
                        "fovY": round(fov_y, 4),
                    },
                    "furniture": furniture,
                    "intrinsics": k,
                }
            )
        out_rooms.append(
            {
                "id": f"f{i:02d}",
                "w": round(w, 3),
                "d": round(d, 3),
                "h": round(h, 3),
                "furnished": True,
                "furniture": [{**f, "category": category[f["assetId"]]} for f in furniture],
                "photos": photos,
            }
        )
    return {
        "version": 1,
        "profile": "furniture",
        "seed": seed,
        "f35": F35,
        "turn": "right",
        "rooms": out_rooms,
    }


# --- M10 "home" profile -------------------------------------------------------------------------

ROOM_KINDS = ("kitchen", "bathroom", "bedroom", "living")


def _wall_pose(side: str, t: float, sz: float, w: float, d: float) -> tuple[float, float, float]:
    """Centre and yaw of a piece whose back is against `side`, `t` metres along that wall."""
    if side == "north":
        return t, sz / 2 + 0.02, 0.0
    if side == "south":
        return t, d - sz / 2 - 0.02, math.pi
    if side == "west":
        return sz / 2 + 0.02, t, math.pi / 2
    return w - sz / 2 - 0.02, t, -math.pi / 2


class _Room:
    """Placement state of one room: footprints taken on the floor, and the items so far."""

    def __init__(self, rng: random.Random, w: float, d: float, cam: list[float]) -> None:
        self.rng, self.w, self.d = rng, w, d
        self.items: list[dict] = []
        self.taken: list[Box] = [(cam[0] - 0.6, cam[2] - 0.6, cam[0] + 0.6, cam[2] + 0.6)]

    def along(self, side: str) -> float:
        return self.w if side in ("north", "south") else self.d

    def against(self, a: dict, sides: list[str] | None = None, corner: bool = False) -> bool:
        """Puts `a` against one of `sides` (any wall by default), at its mounting height."""
        sx, sz = a["dimensions"]["x"], a["dimensions"]["z"]
        y = a.get("elevation", 0.0) or 0.0
        for side in self.rng.sample(
            sides or ["north", "south", "east", "west"], k=len(sides or "nsew")
        ):
            length = self.along(side)
            if sx > length - 0.3:
                continue
            for _ in range(6):
                if corner:
                    t = self.rng.choice([sx / 2 + 0.02, length - sx / 2 - 0.02])
                else:
                    t = self.rng.uniform(sx / 2 + 0.05, length - sx / 2 - 0.05)
                x, z, rot = _wall_pose(side, t, sz, self.w, self.d)
                fp = _footprint(x, z, sx, sz, rot, margin=0.05)
                if _overlaps(fp, self.taken):
                    continue
                self.taken.append(fp)
                self.items.append(_item(a, x, z, rot, y))
                return True
        return False

    def free(self, a: dict, overlap_ok: bool = False) -> bool:
        sx, sz = a["dimensions"]["x"], a["dimensions"]["z"]
        for _ in range(12):
            rot = self.rng.choice([0.0, math.pi / 2, math.pi, -math.pi / 2])
            half = max(sx, sz) / 2 + 0.1
            if half * 2 >= min(self.w, self.d):
                return False
            x = self.rng.uniform(half, self.w - half)
            z = self.rng.uniform(half, self.d - half)
            fp = _footprint(x, z, sx, sz, rot, margin=0.05)
            if not overlap_ok and _overlaps(fp, self.taken):
                continue
            if not overlap_ok:
                self.taken.append(fp)
            self.items.append(_item(a, x, z, rot))
            return True
        return False


def _kitchen_run(r: _Room, by_id: dict[str, dict], finish: str) -> None:
    """Units side by side along one wall: a column at one end, base units with sink, hob and
    dishwasher, wall units above some of them and a hood over the hob."""
    side = r.rng.choice(["north", "south", "east", "west"])
    length = r.along(side)
    column = r.rng.choice(["kitchen-fridge-column-60", "kitchen-oven-column-60", "fridge"])
    seq = [by_id["fridge-combi-white"] if column == "fridge" else by_id[f"{column}-{finish}"]]
    middle = [
        "kitchen-sink-80",
        "kitchen-dishwasher-60",
        "kitchen-hob-60",
        "kitchen-drawers-60",
        "kitchen-base-60",
        "kitchen-base-45",
    ]
    r.rng.shuffle(middle)
    used = seq[0]["dimensions"]["x"] + 0.1
    for m in middle:
        a = by_id[f"{m}-{finish}"]
        if used + a["dimensions"]["x"] > length - 0.1:
            continue
        seq.append(a)
        used += a["dimensions"]["x"]
    t = 0.05
    for a in seq:
        sx, sz = a["dimensions"]["x"], a["dimensions"]["z"]
        x, z, rot = _wall_pose(side, t + sx / 2, sz, r.w, r.d)
        r.taken.append(_footprint(x, z, sx, sz, rot, margin=0.02))
        r.items.append(_item(a, x, z, rot))
        hob = a["id"].startswith("kitchen-hob")
        tall = a["dimensions"]["y"] > 1.5
        if hob:
            hood = by_id[r.rng.choice(["hood-steel-60", "hood-white-60"])]
            hx, hz, _ = _wall_pose(side, t + sx / 2, hood["dimensions"]["z"], r.w, r.d)
            r.items.append(_item(hood, hx, hz, rot, hood["elevation"]))
        elif not tall and sx >= 0.6 and r.rng.random() < 0.6:
            unit = by_id[f"kitchen-wall-60-{finish}"]
            ux, uz, _ = _wall_pose(side, t + sx / 2, unit["dimensions"]["z"], r.w, r.d)
            r.items.append(_item(unit, ux, uz, rot, unit["elevation"]))
        t += sx


def furnish_home(kind: str, r: _Room, by_id: dict[str, dict], cat: dict[str, list[dict]]) -> None:
    pick = r.rng.choice
    if kind == "kitchen":
        finish = pick(["white", "oak", "anthracite", "cream"])
        _kitchen_run(r, by_id, finish)
        if r.rng.random() < 0.5:
            r.against(pick([by_id["washer-white"], by_id["fridge-american-steel"]]))
        r.free(pick(cat["dining-table"]))
    elif kind == "bathroom":
        # The shower or tub first: it needs a corner.
        wet = pick(cat[pick(["shower", "bathtub"])])
        if not r.against(wet, corner=True):
            r.against(by_id["shower-corner-80"], corner=True)
        r.against(pick([by_id["toilet"], by_id["toilet-wall-hung"]]))
        r.against(pick([by_id["basin-pedestal"], by_id["vanity-60-white"], by_id["vanity-80-oak"]]))
        r.against(by_id["towel-radiator"])
        if r.rng.random() < 0.5:
            r.against(pick([by_id["washer-white"], by_id["dryer-white"]]))
    elif kind == "bedroom":
        r.against(pick(cat["bed"]))
        r.against(pick(cat["wardrobe"]))
        r.against(pick(cat["dresser"]))
        r.against(pick(cat["nightstand"]))
        r.free(pick([by_id["lamp-floor"], by_id["plant-large"], by_id["coat-stand"]]))
        r.free(pick(cat["rug"]), overlap_ok=True)
    else:
        r.against(pick(cat["sofa"]))
        unit = pick([a for a in cat["media"] if a["id"].startswith("tv-unit")])
        if r.against(unit):
            tv = by_id["tv-55"]
            last = r.items[-1]
            r.items.append(
                _item(
                    tv, last["position"][0], last["position"][2], last["rotationY"], tv["elevation"]
                )
            )
        r.against(pick(cat["shelf"] + [by_id["bookcase-80-white"]]))
        r.against(pick(cat["radiator"][:2]))
        r.free(pick([by_id["plant-large"], by_id["plant-medium"], by_id["lamp-floor"]]))
        r.free(pick(cat["rug"]), overlap_ok=True)


def generate_home(rooms: int, seed: int) -> dict:
    """M10 profile: the M9 catalogue in kitchens, bathrooms, bedrooms and living rooms."""
    rng = random.Random(seed)
    assets = json.loads(CATALOG.read_text("utf8"))["assets"]
    by_id = {a["id"]: a for a in assets}
    cat: dict[str, list[dict]] = {}
    for a in assets:
        cat.setdefault(a["category"], []).append(a)
    k = intrinsics()
    fov_y = math.degrees(2 * math.atan(HEIGHT / 2 / k["fy"]))
    out_rooms = []
    for i in range(rooms):
        kind = ROOM_KINDS[i % len(ROOM_KINDS)]
        lo, hi = {"kitchen": (2.8, 4.8), "bathroom": (3.0, 4.2)}.get(kind, (3.2, 6.0))
        w, d, h = rng.uniform(lo, hi), rng.uniform(lo, hi), rng.uniform(2.5, 3.0)
        cam = [
            w / 2 + rng.uniform(-0.1, 0.1) * w,
            rng.uniform(1.3, 1.7),
            d / 2 + rng.uniform(-0.1, 0.1) * d,
        ]
        r = _Room(rng, w, d, cam)
        furnish_home(kind, r, by_id, cat)
        base = rng.uniform(-0.1, 0.1)
        photos = []
        for j in range(4):
            photos.append(
                {
                    "id": f"h{i:02d}-p{j}",
                    "seed": rng.randrange(2**31),
                    "width": WIDTH,
                    "height": HEIGHT,
                    "room": {"w": round(w, 3), "d": round(d, 3), "h": round(h, 3)},
                    "camera": {
                        "position": [round(c, 3) for c in cam],
                        "yaw": round(base - j * math.pi / 2 + math.radians(rng.uniform(-8, 8)), 4),
                        "pitch": round(math.radians(rng.uniform(-6, 6)), 4),
                        "roll": round(math.radians(rng.uniform(-2, 2)), 4),
                        "fovY": round(fov_y, 4),
                    },
                    "furniture": r.items,
                    "intrinsics": k,
                }
            )
        out_rooms.append(
            {
                "id": f"h{i:02d}",
                "kind": kind,
                "w": round(w, 3),
                "d": round(d, 3),
                "h": round(h, 3),
                "furnished": True,
                "furniture": [{**f, "category": by_id[f["assetId"]]["category"]} for f in r.items],
                "photos": photos,
            }
        )
    return {
        "version": 1,
        "profile": "home",
        "seed": seed,
        "f35": F35,
        "turn": "right",
        "rooms": out_rooms,
    }


def generate(rooms: int, seed: int) -> dict:
    rng = random.Random(seed)
    assets = []
    if CATALOG.exists():
        assets = [
            a
            for a in json.loads(CATALOG.read_text("utf8"))["assets"]
            if a["category"] in WALL_PIECES
        ]
    k = intrinsics()
    fov_y = math.degrees(2 * math.atan(HEIGHT / 2 / k["fy"]))
    out_rooms = []
    for i in range(rooms):
        w, d, h = rng.uniform(2.4, 6.5), rng.uniform(2.4, 6.5), rng.uniform(2.4, 3.2)
        furnished = bool(assets) and i % 2 == 1  # half the rooms furnished
        furniture = furniture_for(rng, w, d, assets) if furnished else []
        cam = [
            w / 2 + rng.uniform(-0.2, 0.2) * w,
            rng.uniform(1.3, 1.7),
            d / 2 + rng.uniform(-0.2, 0.2) * d,
        ]
        base = rng.uniform(-0.1, 0.1)
        photos = []
        for j in range(4):  # yaw 0 faces north (-Z), then west, south, east (three.js yaw)
            photos.append(
                {
                    "id": f"r{i:02d}-p{j}",
                    "seed": rng.randrange(2**31),
                    "width": WIDTH,
                    "height": HEIGHT,
                    "room": {"w": round(w, 3), "d": round(d, 3), "h": round(h, 3)},
                    "camera": {
                        "position": [round(c, 3) for c in cam],
                        "yaw": round(base + j * math.pi / 2 + math.radians(rng.uniform(-8, 8)), 4),
                        "pitch": round(math.radians(rng.uniform(-6, 6)), 4),
                        "roll": round(math.radians(rng.uniform(-2, 2)), 4),
                        "fovY": round(fov_y, 4),
                    },
                    "furniture": furniture,
                    "intrinsics": k,
                }
            )
        out_rooms.append(
            {
                "id": f"r{i:02d}",
                "w": round(w, 3),
                "d": round(d, 3),
                "h": round(h, 3),
                "furnished": furnished,
                "photos": photos,
            }
        )
    return {"version": 1, "seed": seed, "f35": F35, "rooms": out_rooms}


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--profile", choices=["room", "furniture", "home"], default="room")
    p.add_argument("--rooms", type=int, default=24)
    p.add_argument("--seed", type=int, default=None)
    p.add_argument("--out", type=Path, default=None)
    a = p.parse_args()
    if a.profile == "room":
        a.out = a.out or HERE / "out"
        data = generate(a.rooms, 7 if a.seed is None else a.seed)
    elif a.profile == "furniture":
        a.out = a.out or HERE / "out-furniture"
        data = generate_furniture(a.rooms, 11 if a.seed is None else a.seed)
    else:
        a.out = a.out or HERE / "out-home"
        data = generate_home(a.rooms, 13 if a.seed is None else a.seed)
    a.out.mkdir(parents=True, exist_ok=True)
    (a.out / "specs.json").write_text(json.dumps(data, indent=1), "utf8")
    print(
        f"{len(data['rooms'])} rooms, {sum(len(r['photos']) for r in data['rooms'])} photos -> {a.out}"
    )


if __name__ == "__main__":
    main()
