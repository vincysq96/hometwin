/** Freestanding appliances (M9): fridges, dishwasher, washing machine, dryer, stacked column. */
import { block, cylinder } from './kit.ts';
import type { MaterialName } from './materials.ts';
import { HANDLE_DEPTH, Model } from './parts.ts';

export interface ApplianceParams {
  kind: 'fridge' | 'fridge-american' | 'dishwasher' | 'washer' | 'dryer' | 'washer-dryer';
  finish: 'white' | 'steel';
  width: number;
  height: number;
  depth: number;
}

const body = (p: ApplianceParams): MaterialName =>
  p.finish === 'steel' ? 'applianceSteel' : 'appliance';

/** A vertical bar handle standing off the door face. */
function bar(m: Model, x: number, y0: number, y1: number, z: number): void {
  const r = 0.01;
  m.add('steel', cylinder('y', [x, 0, z + HANDLE_DEPTH - r], r, y0, y1, 12));
  for (const y of [y0 + 0.02, y1 - 0.02])
    m.add('steel', cylinder('z', [x, y, 0], 0.006, z, z + HANDLE_DEPTH - r, 8));
}

/** Front-loading washer or dryer of height h starting at y0, front face at z. */
function frontLoader(
  m: Model,
  p: ApplianceParams,
  y0: number,
  h: number,
  z: number,
  dryer: boolean,
): void {
  const w = p.width;
  const mat = body(p);
  m.add(mat, block(0, y0, z - (p.depth - HANDLE_DEPTH) / 2, w, h, p.depth - HANDLE_DEPTH, 0.01));
  // Control panel along the top, detergent drawer on the left.
  m.add('appliance', block(0, y0 + h - 0.12, z + 0.002, w - 0.02, 0.1, 0.004, 0.002));
  m.add('blackGlass', block(0.08, y0 + h - 0.1, z + 0.004, 0.18, 0.05, 0.003));
  m.add('blackMetal', cylinder('z', [w / 2 - 0.1, y0 + h - 0.07, 0], 0.025, z, z + 0.02, 18));
  m.add(mat, block(-w / 2 + 0.11, y0 + h - 0.115, z + 0.002, 0.17, 0.09, 0.008, 0.003));
  // Round door: a ring and a glass porthole.
  const cy = y0 + h * 0.45;
  const r = Math.min(0.2, w * 0.32);
  m.add(
    dryer ? 'appliance' : 'chrome',
    cylinder('z', [0, cy, 0], r, z, z + HANDLE_DEPTH - 0.004, 32),
  );
  m.add(
    dryer ? 'anthracite' : 'blackGlass',
    cylinder('z', [0, cy, 0], r * 0.72, z, z + HANDLE_DEPTH, 32),
  );
}

export function appliance(p: ApplianceParams): Model {
  const m = new Model();
  const { width: w, height: h, depth: d } = p;
  const face = d / 2 - HANDLE_DEPTH;
  const mat = body(p);
  switch (p.kind) {
    case 'fridge': {
      // Combi: fridge above, freezer below, split at 2/3.
      m.add(mat, block(0, 0, -HANDLE_DEPTH / 2, w, h, d - HANDLE_DEPTH, 0.012));
      const split = h * 0.36;
      m.add('rubber', block(0, split - 0.003, face + 0.0005, w - 0.02, 0.006, 0.002));
      bar(m, -w / 2 + 0.05, split + 0.08, split + 0.55, face);
      bar(m, -w / 2 + 0.05, split - 0.32, split - 0.08, face);
      break;
    }
    case 'fridge-american': {
      m.add(mat, block(0, 0, -HANDLE_DEPTH / 2, w, h, d - HANDLE_DEPTH, 0.012));
      m.add('rubber', block(0, 0.02, face + 0.0005, 0.006, h - 0.04, 0.002));
      bar(m, -0.04, h * 0.35, h * 0.85, face);
      bar(m, 0.04, h * 0.35, h * 0.85, face);
      // Water and ice dispenser on the left door.
      m.add('blackGlass', block(-w / 4, h * 0.55, face + 0.001, 0.16, 0.26, 0.003, 0.002));
      break;
    }
    case 'dishwasher': {
      m.add(mat, block(0, 0, -HANDLE_DEPTH / 2, w, h, d - HANDLE_DEPTH, 0.01));
      m.add('appliance', block(0, h - 0.1, face + 0.001, w - 0.02, 0.08, 0.003, 0.002));
      m.add('blackGlass', block(w * 0.15, h - 0.085, face + 0.003, 0.16, 0.04, 0.002));
      m.add(
        'steel',
        cylinder('x', [0, h - 0.14, face + HANDLE_DEPTH - 0.01], 0.01, -w * 0.3, w * 0.3, 12),
      );
      for (const dx of [-w * 0.27, w * 0.27])
        m.add(
          'steel',
          cylinder('z', [dx, h - 0.14, 0], 0.006, face, face + HANDLE_DEPTH - 0.01, 8),
        );
      m.add('plinth', block(0, 0, face - 0.01, w - 0.02, 0.08, 0.004));
      break;
    }
    case 'washer':
    case 'dryer':
      frontLoader(m, p, 0, h, face, p.kind === 'dryer');
      break;
    case 'washer-dryer': {
      const each = (h - 0.02) / 2;
      frontLoader(m, p, 0, each, face, false);
      m.add('blackMetal', block(0, each, -HANDLE_DEPTH / 2, w, 0.02, d - HANDLE_DEPTH));
      frontLoader(m, p, each + 0.02, each, face, true);
      break;
    }
  }
  return m;
}
