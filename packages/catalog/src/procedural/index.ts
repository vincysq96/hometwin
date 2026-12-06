/**
 * Registry of the parametric generators (M9, ADR 0021). A catalogue source with
 * `"source": "procedural"` names a generator and its parameters; `generate()` validates them and
 * returns the parts, which the build turns into glTF like any downloaded model.
 */
import { appliance, type ApplianceParams } from './appliances.ts';
import { bathtub, sanitary, shower, towelRadiator, washbasin } from './bathroom.ts';
import { bed, coatStand, storageCase } from './bedroom.ts';
import type { Part } from './gltf.ts';
import { hood, KITCHEN_KINDS, kitchenUnit } from './kitchen.ts';
import {
  bookcase,
  desk,
  diningChair,
  lamp,
  media,
  radiator,
  rug,
  sofa,
  swivelChair,
  table,
} from './living.ts';
import { FINISHES } from './materials.ts';
import type { Model } from './parts.ts';

export { toDocument, type Part } from './gltf.ts';
export { bounds, signedVolume } from './kit.ts';

type Value = string | number;
export type Params = Record<string, Value>;

interface GeneratorSpec {
  /** Allowed values of the string parameters (all required). */
  options: Record<string, readonly string[]>;
  build: (p: Params) => Model;
}

const FINISH_NAMES = Object.keys(FINISHES);

// The casts are safe: validateParams() checks every option before build() runs.
export const GENERATORS: Record<string, GeneratorSpec> = {
  kitchen: {
    options: { kind: KITCHEN_KINDS, finish: FINISH_NAMES },
    build: (p) => kitchenUnit(p as unknown as Parameters<typeof kitchenUnit>[0]),
  },
  hood: {
    options: { finish: ['steel', 'black', 'white'] },
    build: (p) => hood(p as unknown as Parameters<typeof hood>[0]),
  },
  appliance: {
    options: {
      kind: ['fridge', 'fridge-american', 'dishwasher', 'washer', 'dryer', 'washer-dryer'],
      finish: ['white', 'steel'],
    },
    build: (p) => appliance(p as unknown as ApplianceParams),
  },
  sanitary: {
    options: { kind: ['toilet', 'toilet-wall', 'bidet'] },
    build: (p) => sanitary(p as unknown as Parameters<typeof sanitary>[0]),
  },
  basin: {
    options: { kind: ['pedestal', 'vanity'], finish: FINISH_NAMES },
    build: (p) => washbasin(p as unknown as Parameters<typeof washbasin>[0]),
  },
  shower: {
    options: { enclosure: ['corner', 'front', 'walk-in'] },
    build: (p) => shower(p as unknown as Parameters<typeof shower>[0]),
  },
  bathtub: {
    options: { shape: ['rect', 'corner'] },
    build: (p) => bathtub(p as unknown as Parameters<typeof bathtub>[0]),
  },
  'towel-radiator': {
    options: {},
    build: (p) => towelRadiator(p as unknown as Parameters<typeof towelRadiator>[0]),
  },
  bed: {
    options: { frame: ['oak', 'fabric', 'white'] },
    build: (p) => bed(p as unknown as Parameters<typeof bed>[0]),
  },
  case: {
    options: {
      kind: ['wardrobe', 'wardrobe-sliding', 'chest', 'dresser', 'shoe-cabinet'],
      finish: FINISH_NAMES,
    },
    build: (p) => storageCase(p as unknown as Parameters<typeof storageCase>[0]),
  },
  'coat-stand': {
    options: {},
    build: (p) => coatStand(p as unknown as Parameters<typeof coatStand>[0]),
  },
  desk: {
    options: { kind: ['simple', 'drawers'], finish: FINISH_NAMES },
    build: (p) => desk(p as unknown as Parameters<typeof desk>[0]),
  },
  chair: {
    options: { kind: ['gaming', 'office'] },
    build: (p) => swivelChair(p as unknown as Parameters<typeof swivelChair>[0]),
  },
  sofa: {
    options: { kind: ['straight', 'corner'], fabric: ['fabricGrey', 'fabricBeige', 'fabricBlue'] },
    build: (p) => sofa(p as unknown as Parameters<typeof sofa>[0]),
  },
  media: {
    options: { kind: ['tv-unit', 'tv'], finish: FINISH_NAMES },
    build: (p) => media(p as unknown as Parameters<typeof media>[0]),
  },
  bookcase: {
    options: { finish: FINISH_NAMES },
    build: (p) => bookcase(p as unknown as Parameters<typeof bookcase>[0]),
  },
  rug: {
    options: { shape: ['rect', 'round'], tone: ['light', 'dark'] },
    build: (p) => rug(p as unknown as Parameters<typeof rug>[0]),
  },
  lamp: {
    options: { kind: ['floor', 'table'] },
    build: (p) => lamp(p as unknown as Parameters<typeof lamp>[0]),
  },
  table: {
    options: { shape: ['rect', 'round'], finish: FINISH_NAMES },
    build: (p) => table(p as unknown as Parameters<typeof table>[0]),
  },
  'dining-chair': {
    options: { finish: FINISH_NAMES },
    build: (p) => diningChair(p as unknown as Parameters<typeof diningChair>[0]),
  },
  radiator: {
    options: {},
    build: (p) => radiator(p as unknown as Parameters<typeof radiator>[0]),
  },
};

const SIZE_KEYS = ['width', 'height', 'depth'] as const;

/** Problems with a generator name and its parameters (empty = valid). */
export function validateParams(generator: string, params: unknown): string[] {
  const spec = GENERATORS[generator];
  if (!spec) return [`unknown generator "${generator}"`];
  if (typeof params !== 'object' || params === null) return ['params must be an object'];
  const p = params as Record<string, unknown>;
  const problems: string[] = [];
  for (const k of SIZE_KEYS) {
    const v = p[k];
    if (typeof v !== 'number' || !(v > 0 && v <= 5)) problems.push(`${k} must be in (0, 5] m`);
  }
  for (const [k, allowed] of Object.entries(spec.options)) {
    if (!allowed.includes(String(p[k]))) problems.push(`${k} must be one of ${allowed.join(', ')}`);
  }
  for (const k of Object.keys(p)) {
    if (!(SIZE_KEYS as readonly string[]).includes(k) && !(k in spec.options))
      problems.push(`unknown parameter "${k}"`);
  }
  return problems;
}

/** Builds the parts of a parametric piece; throws on invalid parameters. */
export function generate(generator: string, params: Params): Part[] {
  const problems = validateParams(generator, params);
  if (problems.length) throw new Error(`${generator}: ${problems.join('; ')}`);
  return (GENERATORS[generator] as GeneratorSpec).build(params).parts;
}
