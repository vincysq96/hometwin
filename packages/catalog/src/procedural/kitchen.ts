/**
 * Kitchen units (M9): base units with worktop, sink and hob units, wall units, tall columns with
 * oven, fridge or pantry, an island, and a chimney hood. Sizes follow the usual European modules
 * (45/60/90/120 cm wide, 90 cm worktop height, 60 cm deep carcass).
 */
import { block, cylinder } from './kit.ts';
import type { FinishName } from './materials.ts';
import { basin, doors, drawers, finish, front, HANDLE_DEPTH, Model, roundedRect } from './parts.ts';

export const KITCHEN_KINDS = [
  'base',
  'drawers',
  'sink',
  'hob',
  'corner',
  'dishwasher',
  'wall',
  'oven-column',
  'fridge-column',
  'pantry',
  'island',
] as const;
export type KitchenKind = (typeof KITCHEN_KINDS)[number];

export interface KitchenParams {
  kind: KitchenKind;
  finish: FinishName;
  width: number;
  height: number;
  depth: number;
}

const PLINTH = 0.1;
const WORKTOP = 0.04;

/** A chrome mixer tap standing at (x, y, z) with its spout towards +Z. */
export function tap(m: Model, x: number, y: number, z: number, reach = 0.2, height = 0.3): void {
  m.add('chrome', cylinder('y', [x, 0, z], 0.025, y, y + 0.05, 16));
  m.add('chrome', cylinder('y', [x, 0, z], 0.012, y + 0.05, y + height, 12));
  m.add('chrome', cylinder('z', [x, y + height - 0.012, 0], 0.012, z, z + reach, 12));
  m.add(
    'chrome',
    cylinder('y', [x, 0, z + reach - 0.012], 0.012, y + height - 0.06, y + height - 0.012, 12),
  );
  m.add('chrome', block(x + 0.03, y + 0.06, z, 0.05, 0.012, 0.012));
}

/** Worktop with an optional rectangular hole (sink), as up to four slabs around it. */
function worktop(
  m: Model,
  material: Parameters<Model['add']>[0],
  w: number,
  d: number,
  y: number,
  hole?: { x0: number; x1: number; z0: number; z1: number },
): void {
  const z0 = -d / 2;
  const z1 = d / 2;
  if (!hole) {
    m.add(material, block(0, y, 0, w, WORKTOP, d, 0.003));
    return;
  }
  const slabs: [number, number, number, number][] = [
    [-w / 2, w / 2, z0, hole.z0],
    [-w / 2, w / 2, hole.z1, z1],
    [-w / 2, hole.x0, hole.z0, hole.z1],
    [hole.x1, w / 2, hole.z0, hole.z1],
  ];
  for (const [a, b, c, e] of slabs) {
    if (b - a > 1e-4 && e - c > 1e-4)
      m.add(material, block((a + b) / 2, y, (c + e) / 2, b - a, WORKTOP, e - c, 0.002));
  }
}

/** Oven: black glass door with a steel bar and a control strip, front face at z. */
function oven(m: Model, w: number, y0: number, y1: number, z: number): void {
  const h = y1 - y0;
  m.add('applianceSteel', block(0, y1 - 0.09, z - 0.01, w - 0.01, 0.09, 0.02, 0.002));
  m.add('blackGlass', block(0, y0, z - 0.012, w - 0.01, h - 0.095, 0.024, 0.003));
  m.add(
    'steel',
    cylinder('x', [0, y1 - 0.13, z + HANDLE_DEPTH - 0.02], 0.009, -w * 0.38, w * 0.38, 12),
  );
  for (const dx of [-w * 0.33, w * 0.33])
    m.add('steel', cylinder('z', [dx, y1 - 0.13, 0], 0.005, z, z + HANDLE_DEPTH - 0.02, 8));
  for (const dx of [-0.18, -0.12, 0.12, 0.18])
    m.add('blackMetal', cylinder('z', [dx, y1 - 0.045, 0], 0.014, z, z + 0.012, 14));
}

export function kitchenUnit(p: KitchenParams): Model {
  const f = finish(p.finish);
  const m = new Model();
  const { width: w, height: h, depth: d } = p;
  const face = d / 2 - HANDLE_DEPTH; // door faces; handles reach the worktop edge
  const carcass = (y0: number, y1: number, depth: number, zBack = -d / 2) =>
    m.add(f.carcass, block(0, y0, zBack + depth / 2, w, y1 - y0, depth));

  switch (p.kind) {
    case 'wall': {
      carcass(0, h, d - HANDLE_DEPTH - 0.018);
      // Wall units open from below: handles at the bottom.
      doors(m, f, -w / 2, w / 2, 0, h, face, w > 0.6 ? 2 : 1, 'bottom');
      return m;
    }
    case 'oven-column':
    case 'fridge-column':
    case 'pantry': {
      m.add('plinth', block(0, 0, -0.04, w - 0.01, PLINTH, d - 0.1));
      carcass(PLINTH, h, d - HANDLE_DEPTH - 0.018);
      const top = h;
      if (p.kind === 'oven-column') {
        const ovenBottom = 0.75;
        const ovenTop = 1.35;
        drawers(m, f, -w / 2, w / 2, PLINTH, ovenBottom, face, [0.5, 0.5]);
        oven(m, w, ovenBottom + 0.005, ovenTop, face);
        // A microwave-style compact oven above.
        oven(m, w, ovenTop + 0.01, ovenTop + 0.45, face);
        front(m, f, {
          x0: -w / 2,
          x1: w / 2,
          y0: ovenTop + 0.46,
          y1: top,
          z: face,
          handle: 'bottom',
        });
      } else if (p.kind === 'fridge-column') {
        front(m, f, { x0: -w / 2, x1: w / 2, y0: PLINTH, y1: 0.85, z: face, handle: 'top' });
        front(m, f, { x0: -w / 2, x1: w / 2, y0: 0.85, y1: 1.75, z: face, handle: 'left' });
        front(m, f, { x0: -w / 2, x1: w / 2, y0: 1.75, y1: top, z: face, handle: 'bottom' });
      } else {
        doors(m, f, -w / 2, w / 2, PLINTH, 1.75, face, w > 0.6 ? 2 : 1);
        doors(m, f, -w / 2, w / 2, 1.75, top, face, w > 0.6 ? 2 : 1, 'bottom');
      }
      return m;
    }
    default:
      break;
  }

  // Base units: plinth, carcass, worktop at h - 4 cm.
  const isIsland = p.kind === 'island';
  const carcassDepth = isIsland ? 0.6 : d - HANDLE_DEPTH - 0.02;
  const zBack = -d / 2;
  const topY = h - WORKTOP;
  m.add(
    'plinth',
    block(0, 0, zBack + (carcassDepth - 0.06) / 2, w - 0.01, PLINTH, carcassDepth - 0.06),
  );
  m.add(
    f.carcass,
    block(0, PLINTH, zBack + carcassDepth / 2, w - 0.002, topY - PLINTH, carcassDepth),
  );
  const doorFace = isIsland ? zBack + carcassDepth + 0.018 : face;
  const y0 = PLINTH;
  const y1 = topY - 0.003;
  if (p.kind === 'sink') {
    const bowlW = Math.min(0.5, w - 0.2) * (w >= 1.1 ? 1.6 : 1);
    const hole = { x0: -bowlW / 2, x1: bowlW / 2, z0: -0.2, z1: 0.2 };
    worktop(m, f.worktop, w, d, topY, hole);
    const outer = roundedRect(bowlW, 0.4, 0.02);
    const inner = roundedRect(bowlW - 0.02, 0.38, 0.015);
    for (const mesh of basin(outer, inner, topY - 0.18, topY - 0.17, h - 0.001))
      m.add('steel', mesh);
    tap(m, 0, h, -0.25, 0.2, 0.3);
    doors(m, f, -w / 2, w / 2, y0, y1, doorFace, w > 0.6 ? 2 : 1);
    return m;
  }
  worktop(m, f.worktop, w, d, topY);
  switch (p.kind) {
    case 'base':
      // One drawer over the doors.
      drawers(m, f, -w / 2, w / 2, y1 - 0.15, y1, doorFace, [1]);
      doors(m, f, -w / 2, w / 2, y0, y1 - 0.15, doorFace, w > 0.6 ? 2 : 1);
      break;
    case 'drawers':
      drawers(m, f, -w / 2, w / 2, y0, y1, doorFace, [0.24, 0.38, 0.38]);
      break;
    case 'hob': {
      drawers(m, f, -w / 2, w / 2, y0, y1, doorFace, [0.24, 0.38, 0.38]);
      m.add('blackGlass', block(0, h, -0.02, Math.min(0.59, w - 0.02), 0.004, 0.52, 0.002));
      // Cooking zones, printed on the glass.
      for (const [dx, dz, r] of [
        [-0.14, -0.13, 0.09],
        [0.14, -0.13, 0.07],
        [-0.14, 0.1, 0.07],
        [0.14, 0.1, 0.09],
      ] as const)
        m.add(
          'anthracite',
          cylinder('y', [dx * (w / 0.6), 0, dz - 0.02], r, h + 0.004, h + 0.0045, 24),
        );
      break;
    }
    case 'corner': {
      // Blind corner: a fixed panel on the left, a door on the right.
      front(m, f, { x0: -w / 2, x1: -w / 2 + (w - 0.45), y0, y1, z: doorFace, handle: 'none' });
      doors(m, f, w / 2 - 0.45, w / 2, y0, y1, doorFace, 1, 'left');
      break;
    }
    case 'dishwasher':
      // Integrated dishwasher: one tall panel with the control strip hidden on top.
      front(m, f, { x0: -w / 2, x1: w / 2, y0, y1, z: doorFace, handle: 'top' });
      break;
    case 'island': {
      drawers(m, f, -w / 2, w / 2 - (w > 1.2 ? w / 2 : 0), y0, y1, doorFace, [0.24, 0.38, 0.38]);
      if (w > 1.2) doors(m, f, 0, w / 2, y0, y1, doorFace, 2);
      // Back panel on the overhang side, under the worktop.
      m.add(f.carcass, block(0, PLINTH, zBack + 0.01, w - 0.002, topY - PLINTH, 0.02));
      break;
    }
    default:
      throw new Error(`unknown kitchen unit ${String(p.kind)}`);
  }
  return m;
}

export interface HoodParams {
  width: number;
  height: number;
  depth: number;
  finish: 'steel' | 'black' | 'white';
}

/** Chimney hood: a canopy at the bottom and a chimney up to the top, back against the wall. */
export function hood(p: HoodParams): Model {
  const m = new Model();
  const mat =
    p.finish === 'steel' ? 'applianceSteel' : p.finish === 'black' ? 'anthracite' : 'appliance';
  const canopyH = 0.08;
  m.add(mat, block(0, 0, 0, p.width, canopyH, p.depth, 0.004));
  m.add(
    mat,
    block(
      0,
      canopyH,
      -p.depth / 2 + 0.13,
      Math.min(0.28, p.width * 0.45),
      p.height - canopyH,
      0.26,
      0.003,
    ),
  );
  // Control strip on the canopy's front edge.
  m.add(
    'blackMetal',
    block(0, canopyH * 0.3, p.depth / 2 - 0.001, p.width * 0.3, canopyH * 0.4, 0.002),
  );
  return m;
}
