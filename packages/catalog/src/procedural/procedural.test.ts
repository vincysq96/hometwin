import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import validator from 'gltf-validator';
import { describe, expect, it } from 'vitest';
import type { SourceEntry } from '../catalog.ts';
import { generate, GENERATORS, toDocument, validateParams, type Params } from './index.ts';
import {
  block,
  bounds,
  box,
  cylinder,
  isConvex,
  lathe,
  merge,
  prism,
  signedVolume,
  transform,
  type Mesh,
} from './kit.ts';
import { MATERIALS, srgbToLinear, type MaterialName } from './materials.ts';
import { basin, ellipse, flip, roundedRect } from './parts.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const sources = (
  JSON.parse(readFileSync(join(root, 'catalog.sources.json'), 'utf8')) as { assets: SourceEntry[] }
).assets;
const procedural = sources.filter((s) => s.source === 'procedural');

const unitNormals = (m: Mesh) => {
  for (let i = 0; i < m.normals.length; i += 3) {
    const l = Math.hypot(m.normals[i] ?? 0, m.normals[i + 1] ?? 0, m.normals[i + 2] ?? 0);
    if (Math.abs(l - 1) > 1e-6) return false;
  }
  return true;
};

type V = [number, number, number];
const vec = (arr: readonly number[], i: number): V => [
  arr[i * 3] ?? 0,
  arr[i * 3 + 1] ?? 0,
  arr[i * 3 + 2] ?? 0,
];
const minus = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const crossV = (a: V, b: V): V => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** Every triangle's winding agrees with the normal stored on its first vertex. */
const windingMatchesNormals = (m: Mesh) => {
  for (let t = 0; t < m.indices.length; t += 3) {
    const [a, b, c] = [m.indices[t] ?? 0, m.indices[t + 1] ?? 0, m.indices[t + 2] ?? 0];
    const A = vec(m.positions, a);
    const n = crossV(minus(vec(m.positions, b), A), minus(vec(m.positions, c), A));
    const area = Math.hypot(...n);
    if (area < 1e-12) continue;
    const stored = vec(m.normals, a);
    if ((n[0] * stored[0] + n[1] * stored[1] + n[2] * stored[2]) / area < 0.2) return false;
  }
  return true;
};

describe('modelling kit', () => {
  it('a sharp box is closed, faces outwards and has the right volume', () => {
    const m = box([0, 0, 0], [1, 2, 3]);
    expect(signedVolume(m)).toBeCloseTo(6, 9);
    expect(m.indices.length / 3).toBe(12);
    expect(unitNormals(m)).toBe(true);
    expect(windingMatchesNormals(m)).toBe(true);
  });

  it('a chamfered box keeps its extent and loses only the edges', () => {
    const m = box([-0.5, 0, -0.5], [0.5, 1, 0.5], 0.05);
    const b = bounds([m]);
    expect(b.min).toEqual([-0.5, 0, -0.5]);
    expect(b.max).toEqual([0.5, 1, 0.5]);
    expect(m.indices.length / 3).toBe(6 * 2 + 12 * 2 + 8);
    const v = signedVolume(m);
    expect(v).toBeLessThan(1);
    expect(v).toBeGreaterThan(0.98);
    expect(windingMatchesNormals(m)).toBe(true);
  });

  it('caps the chamfer on thin boxes and rejects empty ones', () => {
    const thin = box([0, 0, 0], [1, 0.01, 1], 0.5);
    expect(bounds([thin]).max[1]).toBeCloseTo(0.01, 9);
    expect(signedVolume(thin)).toBeGreaterThan(0);
    expect(() => box([0, 0, 0], [1, 0, 1])).toThrow(/empty/);
  });

  it('block() is a box from its bottom-centre point', () => {
    const b = bounds([block(1, 2, 3, 0.4, 0.5, 0.6)]);
    expect(b.min[0]).toBeCloseTo(0.8, 9);
    expect(b.min[1]).toBeCloseTo(2, 9);
    expect(b.max[2]).toBeCloseTo(3.3, 9);
  });

  it('cylinders along each axis are closed, outward and close to πr²h', () => {
    for (const axis of ['x', 'y', 'z'] as const) {
      const m = cylinder(axis, [0.1, 0.2, 0.3], 0.5, -1, 1, 48);
      expect(signedVolume(m)).toBeCloseTo(Math.PI * 0.25 * 2, 1);
      expect(unitNormals(m)).toBe(true);
      expect(windingMatchesNormals(m)).toBe(true);
    }
    const b = bounds([cylinder('x', [0, 1, 2], 0.5, -1, 1)]);
    expect(b.min[0]).toBe(-1);
    expect(b.max[1]).toBeCloseTo(1.5, 9);
    expect(b.max[2]).toBeCloseTo(2.5, 2);
  });

  it('a lathe follows its profile and skips degenerate rings', () => {
    const cone = lathe(
      'y',
      [0, 0, 0],
      [
        [0, 0],
        [1, 0],
        [0, 1],
      ],
      64,
    );
    expect(signedVolume(cone)).toBeCloseTo(Math.PI / 3, 2);
    expect(
      lathe(
        'y',
        [0, 0, 0],
        [
          [0, 0],
          [0, 1],
        ],
      ).indices,
    ).toHaveLength(0);
  });

  it('prisms need a convex outline', () => {
    expect(
      isConvex([
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ]),
    ).toBe(true);
    expect(
      isConvex([
        [0, 0],
        [1, 0],
        [0.2, 0.2],
        [0, 1],
      ]),
    ).toBe(false);
    expect(() =>
      prism(
        [
          [0, 0],
          [1, 0],
        ],
        0,
        1,
      ),
    ).toThrow(/3 points/);
    expect(() =>
      prism(
        [
          [0, 0],
          [1, 0],
          [0.2, 0.2],
          [0, 1],
        ],
        0,
        1,
      ),
    ).toThrow(/convex/);
    // Either winding gives an outward solid.
    expect(
      signedVolume(
        prism(
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
          ],
          0,
          2,
        ),
      ),
    ).toBeCloseTo(2, 9);
    expect(
      signedVolume(
        prism(
          [
            [0, 1],
            [1, 1],
            [1, 0],
            [0, 0],
          ],
          0,
          2,
        ),
      ),
    ).toBeCloseTo(2, 9);
  });

  it('transforms keep solids outward, mirrors included', () => {
    const m = box([0, 0, 0], [1, 1, 1]);
    const t = transform(m, {
      scale: [2, 1, 1],
      rotateY: Math.PI / 3,
      rotateX: 0.2,
      translate: [5, 0, 0],
    });
    expect(signedVolume(t)).toBeCloseTo(2, 9);
    expect(unitNormals(t)).toBe(true);
    const mirrored = transform(m, { scale: [-1, 1, 1] });
    expect(signedVolume(mirrored)).toBeCloseTo(1, 9);
    expect(windingMatchesNormals(mirrored)).toBe(true);
    // Yaw follows three.js: +90° turns +Z towards +X.
    const p = transform(block(0, 0, 1, 0.1, 0.1, 0.1), { rotateY: Math.PI / 2 });
    expect(bounds([p]).min[0]).toBeCloseTo(0.95, 9);
  });

  it('merge() concatenates and flip() turns a solid inside out', () => {
    const a = box([0, 0, 0], [1, 1, 1]);
    const b = box([2, 0, 0], [3, 1, 1]);
    expect(signedVolume(merge([a, b]))).toBeCloseTo(2, 9);
    expect(signedVolume(flip(a))).toBeCloseTo(-1, 9);
  });

  it('outlines: rounded rectangles and ellipses are convex and sized', () => {
    for (const o of [roundedRect(1, 0.5, 0.1), roundedRect(1, 0.5, 0), ellipse(0.3, 0.2)]) {
      expect(isConvex(o)).toBe(true);
    }
    const r = roundedRect(1, 0.5, 2); // radius capped
    const xs = r.map((p) => p[0]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(1, 9);
  });

  it('a basin is open on top: its inside floor sits below the rim', () => {
    const parts = basin(roundedRect(1, 0.6, 0.05), roundedRect(0.8, 0.4, 0.04), 0, 0.1, 0.5);
    const b = bounds(parts);
    expect(b.max[1]).toBe(0.5);
    expect(b.min[1]).toBe(0);
    expect(() => basin(roundedRect(1, 1, 0), ellipse(0.3, 0.3), 0, 0.1, 0.5)).toThrow(/differ/);
  });
});

describe('materials', () => {
  it('converts sRGB to linear', () => {
    expect(srgbToLinear('#000000')).toEqual([0, 0, 0]);
    expect(srgbToLinear('#ffffff')).toEqual([1, 1, 1]);
    expect(srgbToLinear('#808080')[0]).toBeCloseTo(0.2158, 3);
    expect(() => srgbToLinear('white')).toThrow(/bad colour/);
  });

  it('every material is physically plausible', () => {
    for (const [name, m] of Object.entries(MATERIALS)) {
      expect(m.metallic, name).toBeGreaterThanOrEqual(0);
      expect(m.metallic, name).toBeLessThanOrEqual(1);
      expect(m.roughness, name).toBeGreaterThan(0);
      expect(m.roughness, name).toBeLessThanOrEqual(1);
    }
  });
});

describe('generator parameters', () => {
  it('accepts valid parameters and explains invalid ones', () => {
    expect(
      validateParams('kitchen', {
        kind: 'base',
        finish: 'oak',
        width: 0.6,
        height: 0.9,
        depth: 0.62,
      }),
    ).toEqual([]);
    expect(validateParams('nope', {})).toEqual(['unknown generator "nope"']);
    expect(validateParams('kitchen', null)).toEqual(['params must be an object']);
    const problems = validateParams('kitchen', {
      kind: 'spaceship',
      finish: 'oak',
      width: 9,
      height: 0.9,
      colour: 1,
    });
    expect(problems).toContain('width must be in (0, 5] m');
    expect(problems).toContain('depth must be in (0, 5] m');
    expect(problems.some((p) => p.startsWith('kind must be one of'))).toBe(true);
    expect(problems).toContain('unknown parameter "colour"');
    expect(() => generate('kitchen', { kind: 'spaceship' })).toThrow(/kitchen: /);
  });

  it('every generator is used by the catalogue', () => {
    const used = new Set(procedural.map((s) => s.generator));
    expect([...used].sort()).toEqual(Object.keys(GENERATORS).sort());
  });
});

const partsOf = (s: SourceEntry) => generate(s.generator as string, s.params as Params);
const where = (s: SourceEntry, material: MaterialName) =>
  bounds(
    partsOf(s)
      .filter((p) => p.material === material)
      .map((p) => p.mesh),
  );
const byId = (id: string) => {
  const s = procedural.find((x) => x.id === id);
  if (!s) throw new Error(id);
  return s;
};

describe('every parametric piece', () => {
  it.each(procedural.map((s) => [s.id, s] as const))('%s measures its parameters', (_id, s) => {
    const parts = partsOf(s);
    const p = s.params as { width: number; height: number; depth: number };
    const b = bounds(parts.map((x) => x.mesh));
    expect(b.max[0] - b.min[0]).toBeCloseTo(p.width, 3);
    expect(b.max[2] - b.min[2]).toBeCloseTo(p.depth, 3);
    expect(b.min[1]).toBeCloseTo(0, 3);
    // Taps, hobs and lids may stand on top of the nominal height, never more than 35 cm.
    expect(b.max[1]).toBeGreaterThanOrEqual(p.height - 1e-3);
    expect(b.max[1]).toBeLessThanOrEqual(p.height + 0.35);
    // Centred on the origin in plan.
    expect(b.min[0] + b.max[0]).toBeCloseTo(0, 2);
    expect(b.min[2] + b.max[2]).toBeCloseTo(0, 2);
    const triangles = parts.reduce((n, x) => n + x.mesh.indices.length / 3, 0);
    expect(triangles).toBeLessThan(20_000);
    for (const x of parts) expect(unitNormals(x.mesh)).toBe(true);
  });
});

describe('front faces +Z, back against the wall at −Z', () => {
  it('kitchen units: handles at the front, the sink tap at the back', () => {
    for (const f of ['white', 'oak', 'anthracite', 'cream']) {
      const unit = byId(`kitchen-base-60-${f}`);
      const handleMat = (
        { white: 'steel', oak: 'blackMetal', anthracite: 'steel', cream: 'chrome' } as const
      )[f as 'white'];
      expect(where(unit, handleMat).min[2]).toBeGreaterThan(0.2);
    }
    const sink = byId('kitchen-sink-120-white');
    expect(where(sink, 'chrome').max[2]).toBeLessThan(0);
    expect(where(sink, 'steel').max[1]).toBeLessThanOrEqual(0.9 + 1e-9);
  });

  it('bathroom: cistern and taps at the back, glass on the open sides', () => {
    expect(where(byId('toilet'), 'chrome').max[2]).toBeLessThan(0);
    expect(where(byId('bathtub-170'), 'chrome').max[2]).toBeLessThan(0);
    const corner = where(byId('shower-corner-80'), 'glass');
    expect(corner.max[2]).toBeCloseTo(0.4, 3); // front
    expect(corner.max[0]).toBeCloseTo(0.4, 3); // right side
    expect(corner.min[0]).toBeGreaterThan(-0.41);
    // The corner tub's straight sides are at the back and on the left.
    const tub = partsOf(byId('bathtub-corner-140'));
    const tb = bounds(tub.map((p) => p.mesh));
    expect(tb.min).toEqual([-0.7, 0, -0.7]);
  });

  it('bedroom and appliances: headboard at the back, fridge handles in front', () => {
    const bed = partsOf(byId('bed-double-oak'));
    const tallest = bed
      .map((p) => bounds([p.mesh]))
      .reduce((a, b) => (b.max[1] > a.max[1] ? b : a));
    expect(tallest.min[2]).toBeCloseTo(-1.06, 3);
    expect(where(byId('fridge-combi-white'), 'steel').min[2]).toBeGreaterThan(0.29);
    expect(where(byId('washer-white'), 'blackGlass').max[2]).toBeCloseTo(0.3, 3);
  });

  it('wall pieces are thin enough to hang', () => {
    for (const s of procedural.filter((x) => x.placement === 'wall')) {
      const p = s.params as { depth: number };
      expect(p.depth, s.id).toBeLessThanOrEqual(0.62);
      expect(s.elevation, s.id).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('glTF output', () => {
  it('one primitive per material, glass blended, linear colours', () => {
    const doc = toDocument('shower', partsOf(byId('shower-corner-90')));
    const prims = doc.getRoot().listMeshes()[0]?.listPrimitives() ?? [];
    const names = prims.map((p) => p.getMaterial()?.getName());
    expect(new Set(names).size).toBe(names.length);
    const glass = doc
      .getRoot()
      .listMaterials()
      .find((m) => m.getName() === 'glass');
    expect(glass?.getAlphaMode()).toBe('BLEND');
    expect(glass?.getBaseColorFactor()[3]).toBeCloseTo(0.28, 6);
    const ceramic = doc
      .getRoot()
      .listMaterials()
      .find((m) => m.getName() === 'ceramic');
    expect(ceramic?.getAlphaMode()).toBe('OPAQUE');
    expect(ceramic?.getBaseColorFactor()[0]).toBeCloseTo(srgbToLinear('#f7f7f4')[0], 6);
  });

  it('skips empty parts and writes a valid GLB for every generator', async () => {
    const io = new NodeIO();
    const empty = toDocument('empty', [
      { material: 'oak', mesh: { positions: [], normals: [], indices: [] } },
    ]);
    expect(empty.getRoot().listMeshes()[0]?.listPrimitives()).toHaveLength(0);
    const firstOfEach = [...new Map(procedural.map((s) => [s.generator, s])).values()];
    for (const s of firstOfEach) {
      const glb = await io.writeBinary(toDocument(s.id, partsOf(s)));
      const report = await validator.validateBytes(new Uint8Array(glb), { maxIssues: 10 });
      expect(report.issues.numErrors, s.id).toBe(0);
    }
  });
});
