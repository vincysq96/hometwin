/** Bedroom and entrance (M9): beds, wardrobes, chests of drawers, shoe cabinet, coat stand. */
import { block, cylinder } from './kit.ts';
import type { FinishName, MaterialName } from './materials.ts';
import { doors, drawers, finish, front, HANDLE_DEPTH, legs, Model } from './parts.ts';

export interface BedParams {
  frame: 'oak' | 'fabric' | 'white';
  width: number;
  height: number;
  depth: number;
}

/** Platform bed: frame, mattress, duvet, pillows and a headboard against the wall (−Z). */
export function bed(p: BedParams): Model {
  const m = new Model();
  const { width: w, height: h, depth: d } = p;
  const frameMat: MaterialName =
    p.frame === 'oak' ? 'oak' : p.frame === 'white' ? 'lacquerWhite' : 'fabricGrey';
  const head = 0.08;
  const frameH = 0.3;
  m.add(frameMat, block(0, 0.06, head / 2, w, frameH - 0.06, d - head, 0.01));
  legs(m, 'blackMetal', w - 0.1, d - head - 0.1, 0.06, 0.04, 0.0);
  m.add(frameMat, block(0, 0, -d / 2 + head / 2, w, h, head, 0.012));
  const mw = w - 0.06;
  const md = d - head - 0.06;
  const mz = head / 2;
  m.add('linenWhite', block(0, frameH - 0.04, mz, mw, 0.22, md, 0.04));
  // Duvet over the lower two thirds, a little wider than the mattress.
  const duvetD = md * 0.7;
  m.add(
    'fabricBeige',
    block(0, frameH + 0.15, mz + md / 2 - duvetD / 2, mw + 0.02, 0.05, duvetD, 0.02),
  );
  const pillows = w > 1.2 ? 2 : 1;
  const pw = (mw - 0.1) / pillows - 0.04;
  for (let i = 0; i < pillows; i++) {
    const x = -mw / 2 + 0.05 + pw / 2 + i * (pw + 0.04) + 0.02;
    m.add('linenWhite', block(x, frameH + 0.18, -d / 2 + head + 0.2, pw, 0.12, 0.34, 0.05));
  }
  return m;
}

export interface CaseParams {
  kind: 'wardrobe' | 'wardrobe-sliding' | 'chest' | 'dresser' | 'shoe-cabinet';
  finish: FinishName;
  width: number;
  height: number;
  depth: number;
}

/** Storage cases with doors or drawers on a plinth. */
export function storageCase(p: CaseParams): Model {
  const m = new Model();
  const f = finish(p.finish);
  const { width: w, height: h, depth: d } = p;
  const face = d / 2 - HANDLE_DEPTH;
  const base = p.kind === 'wardrobe' || p.kind === 'wardrobe-sliding' ? 0.06 : 0.1;
  if (p.kind === 'chest' || p.kind === 'dresser' || p.kind === 'shoe-cabinet') {
    legs(m, f.handle, w - 0.04, d - HANDLE_DEPTH - 0.06, base, 0.03, 0.02, true);
  } else {
    m.add('plinth', block(0, 0, -HANDLE_DEPTH / 2 - 0.02, w - 0.02, base, d - HANDLE_DEPTH - 0.04));
  }
  m.add(
    f.carcass,
    block(0, base, -HANDLE_DEPTH / 2 - 0.009, w, h - base, d - HANDLE_DEPTH - 0.018, 0.003),
  );
  switch (p.kind) {
    case 'wardrobe':
      doors(m, f, -w / 2, w / 2, base, h, face, Math.max(1, Math.round(w / 0.5)));
      break;
    case 'wardrobe-sliding': {
      // Two sliding panels, one in front of the other.
      front(m, f, { x0: -w / 2, x1: 0.01, y0: base, y1: h, z: face - 0.02, handle: 'right' });
      front(m, f, { x0: -0.01, x1: w / 2, y0: base, y1: h, z: face, handle: 'left' });
      break;
    }
    case 'chest':
      drawers(m, f, -w / 2, w / 2, base, h, face, [0.2, 0.2, 0.2, 0.2, 0.2]);
      break;
    case 'dresser':
      drawers(m, f, -w / 2, 0, base, h, face, [1 / 3, 1 / 3, 1 / 3]);
      drawers(m, f, 0, w / 2, base, h, face, [1 / 3, 1 / 3, 1 / 3]);
      break;
    case 'shoe-cabinet': {
      // Tilting flaps: handles at the top of each.
      const n = Math.max(2, Math.round((h - base) / 0.3));
      drawers(
        m,
        f,
        -w / 2,
        w / 2,
        base,
        h,
        face,
        Array.from({ length: n }, () => 1 / n),
      );
      break;
    }
  }
  return m;
}

/** Coat stand: a round base, a pole and hooks at the top. */
export function coatStand(p: { width: number; height: number; depth: number }): Model {
  const m = new Model();
  const r = Math.min(p.width, p.depth) / 2;
  m.add('blackMetal', cylinder('y', [0, 0, 0], r, 0, 0.025, 32));
  m.add('oak', cylinder('y', [0, 0, 0], 0.018, 0.025, p.height, 12));
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const len = r * 0.55;
    m.add(
      'oak',
      block(
        Math.cos(a) * len * 0.5,
        p.height - 0.2,
        Math.sin(a) * len * 0.5,
        Math.abs(Math.cos(a)) * len + 0.02,
        0.02,
        Math.abs(Math.sin(a)) * len + 0.02,
      ),
    );
  }
  return m;
}
