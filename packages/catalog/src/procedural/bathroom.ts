/**
 * Bathroom (M9): toilets and bidet, pedestal basin and vanity units, showers with glass
 * enclosures, bathtubs (rectangular and corner), towel radiator.
 */
import { tap } from './kitchen.ts';
import { block, cylinder, lathe, prism, transform, type Mesh } from './kit.ts';
import type { FinishName } from './materials.ts';
import {
  basin,
  drawers,
  ellipse,
  finish,
  HANDLE_DEPTH,
  Model,
  roundedRect,
  type Outline,
} from './parts.ts';

/** Elliptic bowl shell (a lathe squashed to rx × rz), used by toilets and bidets. */
function bowl(rx: number, rz: number, cz: number, y0: number, y1: number): Mesh[] {
  const r = 1; // unit lathe, scaled below
  const outside = lathe(
    'y',
    [0, 0, 0],
    [
      [0.55 * r, 0],
      [0.62 * r, 0.25],
      [0.85 * r, 0.7],
      [r, 1],
    ],
    32,
  );
  const inside = lathe(
    'y',
    [0, 0, 0],
    [
      [0.86 * r, 1],
      [0.6 * r, 0.6],
      [0.2 * r, 0.35],
      [0, 0.34],
    ],
    32,
  );
  const s: [number, number, number] = [rx, y1 - y0, rz];
  return [
    transform(outside, { scale: s, translate: [0, y0, cz] }),
    transform(inside, { scale: s, translate: [0, y0, cz] }),
    // Flat rim between the outside and the inside edge.
    transform(
      lathe(
        'y',
        [0, 0, 0],
        [
          [r, 1],
          [0.86 * r, 1],
        ],
        32,
      ),
      { scale: s, translate: [0, y0, cz] },
    ),
  ];
}

export interface SanitaryParams {
  kind: 'toilet' | 'toilet-wall' | 'bidet';
  width: number;
  height: number;
  depth: number;
}

export function sanitary(p: SanitaryParams): Model {
  const m = new Model();
  const { width: w, height: h, depth: d } = p;
  const wall = p.kind === 'toilet-wall';
  const seatY = 0.4;
  if (p.kind === 'toilet' || p.kind === 'bidet') {
    // Pedestal from the floor to the bowl.
    const ped = lathe(
      'y',
      [0, 0, 0],
      [
        [0, 0],
        [1, 0],
        [0.8, 0.6],
        [0.9, 1],
      ],
      24,
    );
    m.add(
      'ceramic',
      transform(ped, { scale: [w * 0.33, 0.25, d * 0.28], translate: [0, 0, d * 0.05] }),
    );
  }
  // Toilets get a closed lid (3 cm) on the bowl; the bidet's bowl reaches the top.
  const bowlTop = p.kind === 'bidet' ? h : wall ? h - 0.03 : seatY;
  const bowlBottom = wall ? 0 : 0.2;
  const rx = w / 2;
  const tank = p.kind === 'toilet' ? 0.17 : 0;
  const rz = (d - tank) / 2;
  const cz = d / 2 - rz;
  for (const mesh of bowl(rx, rz, cz, bowlBottom, bowlTop)) m.add('ceramic', mesh);
  if (p.kind === 'toilet') {
    // Cistern against the wall, flush button on top.
    m.add(
      'ceramic',
      block(0, seatY - 0.02, -d / 2 + tank / 2, w * 0.95, h - 0.005 - (seatY - 0.02), tank, 0.015),
    );
    m.add('chrome', cylinder('y', [0, 0, -d / 2 + tank / 2], 0.025, h - 0.005, h, 16));
  }
  if (p.kind !== 'bidet') {
    // Closed seat and lid.
    m.add('ceramic', prism(ellipse(rx * 0.97, rz * 0.97, 0, cz, 32), bowlTop, bowlTop + 0.03));
  } else {
    tap(m, 0, bowlTop - 0.01, -d / 2 + 0.06, 0.08, 0.1);
  }
  if (wall) {
    // Concealed cistern plate on the wall, with the flush button.
    m.add('ceramic', block(0, bowlTop * 0.3, -d / 2 + 0.01, w * 0.9, bowlTop * 0.7, 0.02, 0.004));
  }
  return m;
}

export interface BasinParams {
  kind: 'pedestal' | 'vanity';
  finish: FinishName;
  width: number;
  height: number;
  depth: number;
}

/** Pedestal basin, or a wall-hung vanity with two drawers and an integrated basin. */
export function washbasin(p: BasinParams): Model {
  const m = new Model();
  const { width: w, height: h, depth: d } = p;
  const tapH = 0.15;
  const rim = h - tapH; // basin rim height above the piece's bottom, the tap above it
  const outer = roundedRect(w, d, 0.06);
  const inner = roundedRect(w - 0.1, d - 0.16, 0.05, 0, 0.03);
  if (p.kind === 'pedestal') {
    const ped = lathe(
      'y',
      [0, 0, 0],
      [
        [0, 0],
        [0.09, 0],
        [0.07, 0.3],
        [0.08, rim - 0.12],
        [0, rim - 0.12],
      ],
      24,
    );
    m.add('ceramic', transform(ped, { translate: [0, 0, -0.04] }));
    for (const mesh of basin(outer, inner, rim - 0.15, rim - 0.12, rim)) m.add('ceramic', mesh);
  } else {
    // Wall-hung cabinet under the top; the top overhangs the drawer fronts by 2 cm.
    const f = finish(p.finish);
    const cab = rim - 0.03;
    const face = d / 2 - HANDLE_DEPTH - 0.02;
    m.add(f.carcass, block(0, 0, (-d / 2 + face - 0.018) / 2, w - 0.01, cab, face - 0.018 + d / 2));
    drawers(m, f, -w / 2 + 0.005, w / 2 - 0.005, 0, cab, face, [0.5, 0.5]);
    for (const mesh of basin(outer, inner, cab, cab + 0.01, rim)) m.add('ceramic', mesh);
  }
  tap(m, 0, rim, -d / 2 + 0.06, 0.1, tapH);
  return m;
}

export interface ShowerParams {
  enclosure: 'corner' | 'front' | 'walk-in';
  width: number;
  height: number;
  depth: number;
}

/** Shower tray, glass enclosure and a shower column on the back wall. */
export function shower(p: ShowerParams): Model {
  const m = new Model();
  const { width: w, height: h, depth: d } = p;
  const tray = 0.04;
  const outer = roundedRect(w, d, 0.01);
  const inner = roundedRect(w - 0.06, d - 0.06, 0.008);
  for (const mesh of basin(outer, inner, 0, 0.025, tray)) m.add('ceramic', mesh);
  m.add('chrome', cylinder('y', [0, 0, 0], 0.035, 0.025, 0.027, 20));
  const g = 0.008; // glass thickness
  const prof = 0.02;
  const glassPanel = (x0: number, x1: number, z0: number, z1: number) => {
    const sx = Math.max(x1 - x0, g);
    const sz = Math.max(z1 - z0, g);
    m.add('glass', block((x0 + x1) / 2, tray, (z0 + z1) / 2, sx, h - tray - prof, sz));
    m.add('chrome', block((x0 + x1) / 2, h - prof, (z0 + z1) / 2, sx, prof, sz));
  };
  if (p.enclosure === 'front' || p.enclosure === 'corner') {
    // Fixed panel and sliding door on the front, overlapping.
    glassPanel(-w / 2, 0.02, d / 2 - g - 0.012, d / 2 - 0.012);
    glassPanel(-0.02, w / 2, d / 2 - g, d / 2);
  }
  if (p.enclosure === 'corner') glassPanel(w / 2 - g, w / 2, -d / 2, d / 2 - 0.02);
  if (p.enclosure === 'walk-in') glassPanel(-w / 2 + 0.02, w * 0.1, d / 2 - g, d / 2);
  // Shower column: riser, overhead rain head, mixer.
  const zc = -d / 2 + 0.04;
  m.add('chrome', cylinder('y', [0, 0, zc], 0.012, 0.9, h - 0.1, 12));
  m.add('chrome', cylinder('z', [0, h - 0.11, 0], 0.01, zc, zc + 0.25, 12));
  m.add('chrome', cylinder('y', [0, 0, zc + 0.25], 0.11, h - 0.13, h - 0.115, 24));
  m.add('chrome', block(0, 1.05, zc, 0.16, 0.06, 0.05, 0.01));
  return m;
}

export interface BathtubParams {
  shape: 'rect' | 'corner';
  width: number;
  height: number;
  depth: number;
}

/** Quarter-disc outline of radius r with its square corner at (cx, cz) (back left). */
function quarter(r: number, cx: number, cz: number, seg = 20): Outline {
  const out: Outline = [[cx, cz]];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * (Math.PI / 2);
    out.push([cx + r * Math.cos(a), cz + r * Math.sin(a)]);
  }
  return out;
}

/** Bathtub: rectangular, or a corner tub with a quarter-circle front. Taps on the back rim. */
export function bathtub(p: BathtubParams): Model {
  const m = new Model();
  const { width: w, height: h, depth: d } = p;
  if (p.shape === 'rect') {
    const outer = roundedRect(w, d, 0.03);
    const inner = roundedRect(w - 0.14, d - 0.14, 0.12);
    for (const mesh of basin(outer, inner, 0, 0.1, h)) m.add('ceramic', mesh);
    tap(m, -w / 2 + 0.2, h, -d / 2 + 0.035, 0.12, 0.12);
    return m;
  }
  // Corner tub: walls at the back (−Z) and on the left (−X).
  const r = Math.min(w, d);
  const outer = quarter(r, -w / 2, -d / 2);
  // Inner: same shape shrunk towards the curve's centre, with a wider seat in the corner.
  const inner = quarter(r - 0.3, -w / 2 + 0.14, -d / 2 + 0.14);
  for (const mesh of basin(outer, inner, 0, 0.1, h)) m.add('ceramic', mesh);
  tap(m, -w / 2 + 0.12, h, -d / 2 + 0.12, 0.1, 0.12);
  return m;
}

/** Towel radiator (wall): two rails and horizontal bars. */
export function towelRadiator(p: { width: number; height: number; depth: number }): Model {
  const m = new Model();
  const { width: w, height: h, depth: d } = p;
  const r = 0.015;
  for (const x of [-w / 2 + r, w / 2 - r]) m.add('chrome', cylinder('y', [x, 0, 0], r, 0, h, 12));
  const bars = Math.max(4, Math.round(h / 0.08));
  for (let i = 0; i < bars; i++) {
    const y = 0.05 + (i * (h - 0.1)) / (bars - 1);
    m.add('chrome', cylinder('x', [0, y, d / 2 - 0.011], 0.011, -w / 2 + r, w / 2 - r, 12));
  }
  // Wall brackets.
  for (const y of [0.1, h - 0.1])
    for (const x of [-w / 2 + r, w / 2 - r])
      m.add('chrome', cylinder('z', [x, y, 0], 0.008, -d / 2, 0, 8));
  return m;
}
