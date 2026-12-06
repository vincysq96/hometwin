/**
 * Work and living (M9): desks, gaming and office chairs, sofas, TV unit and television,
 * bookcase, rugs, lamps and radiators.
 */
import { block, cylinder, lathe, transform } from './kit.ts';
import type { FinishName, MaterialName } from './materials.ts';
import { drawers, finish, HANDLE_DEPTH, legs, Model, front } from './parts.ts';

export interface DeskParams {
  kind: 'simple' | 'drawers';
  finish: FinishName;
  width: number;
  height: number;
  depth: number;
}

export function desk(p: DeskParams): Model {
  const m = new Model();
  const f = finish(p.finish);
  const { width: w, height: h, depth: d } = p;
  const top = 0.025;
  m.add(f.front, block(0, h - top, 0, w, top, d, 0.004));
  if (p.kind === 'simple') {
    legs(m, 'blackMetal', w, d, h - top, 0.04, 0.03);
    return m;
  }
  // Drawer pedestal on the right, a panel leg on the left.
  const pw = 0.42;
  m.add(
    f.carcass,
    block(w / 2 - pw / 2 - 0.01, 0, -HANDLE_DEPTH / 2, pw, h - top, d - HANDLE_DEPTH - 0.04),
  );
  drawers(
    m,
    f,
    w / 2 - pw - 0.01,
    w / 2 - 0.01,
    0.02,
    h - top,
    d / 2 - HANDLE_DEPTH - 0.02,
    [0.3, 0.3, 0.4],
  );
  m.add(f.carcass, block(-w / 2 + 0.03, 0, 0, 0.025, h - top, d - 0.06));
  return m;
}

export interface ChairParams {
  kind: 'gaming' | 'office';
  width: number;
  height: number;
  depth: number;
}

/** Swivel chair on a five-star base with casters; the gaming one has wings and a headrest. */
export function swivelChair(p: ChairParams): Model {
  const m = new Model();
  const { width: w, height: h, depth: d } = p;
  const gaming = p.kind === 'gaming';
  const shell: MaterialName = gaming ? 'leatherBlack' : 'fabricGrey';
  const accent: MaterialName = gaming ? 'accentRed' : 'fabricGrey';
  const R = Math.min(w, d) / 2 - 0.03; // star radius (caster centres)
  // Five arms, as thin boxes rotated around the column.
  for (let i = 0; i < 5; i++) {
    const a = Math.PI / 2 + (i * 2 * Math.PI) / 5;
    const arm = block(0, 0.05, R / 2, 0.04, 0.035, R);
    m.add('blackMetal', transform(arm, { rotateY: a - Math.PI / 2 }));
    const cx = Math.sin(a - Math.PI / 2) * R;
    const cz = Math.cos(a - Math.PI / 2) * R;
    m.add('rubber', cylinder('x', [0, 0.025, cz], 0.025, cx - 0.015, cx + 0.015, 12));
  }
  const seatY = 0.45;
  m.add('chrome', cylinder('y', [0, 0, 0], 0.025, 0.07, seatY - 0.06, 12));
  m.add('blackMetal', block(0, seatY - 0.06, 0, 0.2, 0.04, 0.2));
  const seatW = w - 0.14;
  const seatD = d * 0.75;
  m.add(shell, block(0, seatY - 0.02, d / 2 - seatD / 2, seatW, 0.1, seatD, 0.03));
  // Backrest at the back of the seat, up to the full height.
  const backD = 0.1;
  const backZ = -d / 2 + backD / 2;
  const backW = gaming ? seatW : seatW * 0.9;
  m.add(shell, block(0, seatY + 0.05, backZ, backW, h - seatY - 0.05, backD, 0.03));
  if (gaming) {
    // Side wings and stripes, a headrest pillow and a lumbar pillow.
    for (const sx of [-1, 1]) {
      m.add(
        accent,
        block(
          sx * (backW / 2 - 0.03),
          seatY + 0.12,
          backZ + backD / 2 + 0.01,
          0.05,
          h - seatY - 0.2,
          0.03,
          0.01,
        ),
      );
      m.add(
        accent,
        block(
          sx * (seatW / 2 - 0.04),
          seatY + 0.07,
          d / 2 - seatD / 2,
          0.06,
          0.03,
          seatD - 0.02,
          0.01,
        ),
      );
    }
    m.add('leatherBlack', block(0, h - 0.24, backZ + backD / 2 + 0.03, 0.24, 0.12, 0.06, 0.03));
    m.add(accent, block(0, seatY + 0.18, backZ + backD / 2 + 0.03, 0.28, 0.14, 0.06, 0.03));
  }
  // Armrests: posts and pads on both sides, reaching the full width.
  for (const sx of [-1, 1]) {
    const x = sx * (w / 2 - 0.04);
    m.add('blackMetal', block(x, seatY - 0.02, 0, 0.03, 0.25, 0.04));
    m.add('rubber', block(x, seatY + 0.23, 0.02, 0.08, 0.03, 0.26, 0.01));
  }
  return m;
}

export interface SofaParams {
  kind: 'straight' | 'corner';
  fabric: 'fabricGrey' | 'fabricBeige' | 'fabricBlue';
  width: number;
  height: number;
  depth: number;
}

/** Modern sofa: base, seat and back cushions, arms; the corner one adds a chaise on the right. */
export function sofa(p: SofaParams): Model {
  const m = new Model();
  const { width: w, height: h, depth: d } = p;
  const mat = p.fabric;
  const seatD = p.kind === 'corner' ? Math.min(0.95, d) : d;
  const zBack = -d / 2;
  const arm = 0.16;
  const legH = 0.08;
  const baseTop = 0.3;
  const seatTop = 0.44;
  const backD = 0.2;
  const runZ = zBack + seatD / 2; // centre of the main run
  // Legs.
  for (const [x, z] of [
    [-w / 2 + 0.06, zBack + 0.06],
    [w / 2 - 0.06, zBack + 0.06],
    [-w / 2 + 0.06, zBack + seatD - 0.06],
    [w / 2 - 0.06, d / 2 - 0.06],
  ] as const)
    m.add('blackMetal', cylinder('y', [x, 0, z], 0.018, 0, legH, 10));
  m.add(mat, block(0, legH, runZ, w, baseTop - legH, seatD, 0.02));
  m.add(mat, block(0, legH, zBack + backD / 2, w, h - legH, backD, 0.04));
  const left = -w / 2 + arm;
  let right = w / 2 - arm;
  m.add(mat, block(-w / 2 + arm / 2, legH, runZ, arm, 0.62 - legH, seatD, 0.04));
  if (p.kind === 'corner') {
    // Chaise on the right, reaching the front.
    const cw = 0.9;
    m.add(
      mat,
      block(w / 2 - cw / 2, legH, (zBack + seatD + d / 2) / 2, cw, baseTop - legH, d - seatD, 0.02),
    );
    m.add(
      mat,
      block(
        w / 2 - cw / 2,
        baseTop,
        (zBack + backD + d / 2) / 2,
        cw - 0.02,
        seatTop - baseTop,
        d - backD - 0.02,
        0.05,
      ),
    );
    right = w / 2 - cw;
  } else {
    m.add(mat, block(w / 2 - arm / 2, legH, runZ, arm, 0.62 - legH, seatD, 0.04));
  }
  const seats = Math.max(1, Math.round((right - left) / 0.65));
  const cw = (right - left) / seats;
  for (let i = 0; i < seats; i++) {
    const x = left + cw * (i + 0.5);
    m.add(
      mat,
      block(x, baseTop, runZ + backD / 2, cw - 0.02, seatTop - baseTop, seatD - backD - 0.02, 0.05),
    );
    m.add(mat, block(x, seatTop, zBack + backD + 0.09, cw - 0.03, h - seatTop - 0.06, 0.16, 0.06));
  }
  return m;
}

export interface MediaParams {
  kind: 'tv-unit' | 'tv';
  finish: FinishName;
  width: number;
  height: number;
  depth: number;
}

/** Low TV unit with flap doors, or a wall-mounted television. */
export function media(p: MediaParams): Model {
  const m = new Model();
  const { width: w, height: h, depth: d } = p;
  if (p.kind === 'tv') {
    m.add('blackMetal', block(0, 0, 0, w, h, d, 0.004));
    m.add('screen', block(0, 0.012, d / 2 - 0.0005, w - 0.024, h - 0.024, 0.001));
    return m;
  }
  const f = finish(p.finish);
  const legH = 0.1;
  legs(m, 'blackMetal', w, d - HANDLE_DEPTH, legH, 0.03, 0.05, true);
  m.add(f.carcass, block(0, legH, -HANDLE_DEPTH / 2, w, h - legH, d - HANDLE_DEPTH, 0.004));
  const n = Math.max(2, Math.round(w / 0.6));
  const dw = w / n;
  for (let i = 0; i < n; i++)
    front(m, f, {
      x0: -w / 2 + i * dw,
      x1: -w / 2 + (i + 1) * dw,
      y0: legH + 0.02,
      y1: h - 0.02,
      z: d / 2 - HANDLE_DEPTH + 0.0,
      handle: 'top',
    });
  return m;
}

/** Open bookcase with shelves and a back panel. */
export function bookcase(p: {
  finish: FinishName;
  width: number;
  height: number;
  depth: number;
}): Model {
  const m = new Model();
  const f = finish(p.finish);
  const { width: w, height: h, depth: d } = p;
  const t = 0.02;
  for (const x of [-w / 2 + t / 2, w / 2 - t / 2]) m.add(f.carcass, block(x, 0, 0, t, h, d));
  m.add(f.carcass, block(0, 0, -d / 2 + 0.005, w - 2 * t, h, 0.01));
  const shelves = Math.max(3, Math.round(h / 0.36));
  for (let i = 0; i <= shelves; i++) {
    const y = Math.min(h - t, 0.05 + (i * (h - 0.05 - t)) / shelves);
    m.add(f.carcass, block(0, y, 0.005, w - 2 * t, t, d - 0.01));
  }
  // A few books on the lower shelves.
  const bookMats: MaterialName[] = [
    'accentRed',
    'fabricBlue',
    'oakDark',
    'fabricBeige',
    'anthracite',
  ];
  for (let s = 0; s < Math.min(3, shelves); s++) {
    const y = 0.05 + (s * (h - 0.05 - t)) / shelves + t;
    let x = -w / 2 + t + 0.02;
    for (let i = 0; i < 7 && x < w / 2 - t - 0.08; i++) {
      const bw = 0.025 + ((i * 7 + s * 3) % 4) * 0.008;
      const bh = 0.2 + ((i * 5 + s) % 3) * 0.03;
      m.add(
        bookMats[(i + s) % bookMats.length] as MaterialName,
        block(x + bw / 2, y, 0, bw, bh, d * 0.7),
      );
      x += bw + 0.002;
    }
  }
  return m;
}

/** Flat rug: rectangular with soft edges, or round. */
export function rug(p: {
  shape: 'rect' | 'round';
  tone: 'light' | 'dark';
  width: number;
  height: number;
  depth: number;
}): Model {
  const m = new Model();
  const mat: MaterialName = p.tone === 'light' ? 'rugWool' : 'rugDark';
  if (p.shape === 'round') {
    m.add(mat, cylinder('y', [0, 0, 0], p.width / 2, 0, p.height, 48));
  } else {
    m.add(mat, block(0, 0, 0, p.width, p.height, p.depth, p.height / 2));
  }
  return m;
}

/** Floor or table lamp: a base, a stem and a fabric shade (a truncated cone). */
export function lamp(p: {
  kind: 'floor' | 'table';
  width: number;
  height: number;
  depth: number;
}): Model {
  const m = new Model();
  const { width: w, height: h } = p;
  const shadeH = p.kind === 'floor' ? 0.32 : 0.2;
  const baseR = p.kind === 'floor' ? w * 0.35 : w * 0.4;
  m.add('blackMetal', cylinder('y', [0, 0, 0], baseR, 0, 0.025, 24));
  m.add(
    p.kind === 'floor' ? 'blackMetal' : 'ceramic',
    p.kind === 'floor'
      ? cylinder('y', [0, 0, 0], 0.012, 0.025, h - shadeH * 0.6, 12)
      : lathe(
          'y',
          [0, 0, 0],
          [
            [0, 0.025],
            [0.06, 0.025],
            [0.09, 0.12],
            [0.05, h - shadeH - 0.02],
            [0.015, h - shadeH],
            [0, h - shadeH],
          ],
          20,
        ),
  );
  m.add(
    'shade',
    lathe(
      'y',
      [0, 0, 0],
      [
        [0, h - shadeH],
        [w / 2, h - shadeH],
        [w * 0.36, h],
        [0, h],
      ],
      32,
    ),
  );
  return m;
}

/** Column radiator (wall): vertical elements between two headers. */
export function radiator(p: { width: number; height: number; depth: number }): Model {
  const m = new Model();
  const { width: w, height: h, depth: d } = p;
  const step = 0.05;
  const n = Math.max(3, Math.floor(w / step));
  const ew = w / n;
  for (let i = 0; i < n; i++)
    m.add('radiatorWhite', block(-w / 2 + ew * (i + 0.5), 0, 0.01, ew * 0.7, h, d - 0.02, 0.006));
  for (const y of [0.03, h - 0.06]) m.add('radiatorWhite', block(0, y, 0.01, w, 0.03, d * 0.5));
  m.add('chrome', cylinder('z', [w / 2 - 0.02, h - 0.05, 0], 0.012, -d / 2, -d / 2 + 0.02, 10));
  return m;
}

export interface TableParams {
  shape: 'rect' | 'round';
  finish: FinishName;
  width: number;
  height: number;
  depth: number;
}

/** Kitchen or dining table: a top on four legs, or on a central pedestal when round. */
export function table(p: TableParams): Model {
  const m = new Model();
  const f = finish(p.finish);
  const { width: w, height: h, depth: d } = p;
  const top = 0.03;
  if (p.shape === 'round') {
    m.add(f.front, cylinder('y', [0, 0, 0], w / 2, h - top, h, 48));
    m.add(f.handle, cylinder('y', [0, 0, 0], 0.04, 0.02, h - top, 16));
    m.add(f.handle, cylinder('y', [0, 0, 0], Math.min(w, d) * 0.25, 0, 0.02, 32));
    return m;
  }
  m.add(f.front, block(0, h - top, 0, w, top, d, 0.004));
  m.add(f.carcass, block(0, h - top - 0.08, 0, w - 0.12, 0.08, d - 0.12));
  legs(m, f.carcass === 'lacquerWhite' ? 'oak' : f.carcass, w, d, h - top, 0.045, 0.04);
  return m;
}

/** Kitchen chair: four legs, a seat and a backrest with two rails. */
export function diningChair(p: {
  finish: FinishName;
  width: number;
  height: number;
  depth: number;
}): Model {
  const m = new Model();
  const f = finish(p.finish);
  const { width: w, height: h, depth: d } = p;
  const seatY = 0.45;
  const wood: MaterialName = f.carcass === 'lacquerWhite' ? 'oak' : f.carcass;
  legs(m, wood, w, d, seatY - 0.03, 0.035, 0.015, true);
  m.add(f.front, block(0, seatY - 0.03, 0, w, 0.03, d, 0.008));
  // Back posts continue the rear legs up to the top.
  for (const sx of [-1, 1])
    m.add(wood, cylinder('y', [sx * (w / 2 - 0.0325), 0, -d / 2 + 0.0325], 0.0175, seatY, h, 12));
  m.add(f.front, block(0, h - 0.12, -d / 2 + 0.0325, w - 0.03, 0.1, 0.025, 0.006));
  m.add(f.front, block(0, seatY + 0.15, -d / 2 + 0.0325, w - 0.05, 0.05, 0.022, 0.006));
  return m;
}
