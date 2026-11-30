import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { HomeScene } from './index';
import { parseScene, validateGeometry, validateScene, validateVariant } from './index';

const fixtures = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
const load = (p: string): unknown => JSON.parse(readFileSync(p, 'utf8')) as unknown;
const dir = (name: string): string[] =>
  readdirSync(join(fixtures, name)).filter((f) => f.endsWith('.json'));

describe('valid fixtures', () => {
  it.each(dir('valid'))('%s validates', (file) => {
    const res = validateScene(load(join(fixtures, 'valid', file)));
    expect(res.ok ? [] : res.issues).toEqual([]);
  });
});

describe('invalid fixtures', () => {
  it.each(dir('invalid'))('%s is rejected with the expected code', (file) => {
    const { expect: code, document } = load(join(fixtures, 'invalid', file)) as {
      expect: string;
      document: unknown;
    };
    const res = validateScene(document);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.issues.map((i) => i.code)).toContain(code);
  });
});

describe('partial validators', () => {
  const scene = load(join(fixtures, 'valid', 'three-rooms.json')) as HomeScene;

  it('validates geometry alone', () => {
    expect(validateGeometry(scene.geometry).ok).toBe(true);
  });

  it('reports geometry integrity problems', () => {
    const broken = structuredClone(scene.geometry);
    const opening = broken.floors[0].openings[0];
    if (opening) opening.wallId = 'missing';
    const res = validateGeometry(broken);
    expect(res.ok).toBe(false);
  });

  it('rejects structurally invalid geometry', () => {
    expect(validateGeometry({ schemaVersion: 1 }).ok).toBe(false);
  });

  it('validates a variant structurally without geometry', () => {
    const variant = structuredClone(scene.variant);
    const item = variant.furniture[0];
    if (item) item.floorId = 'unknown';
    expect(validateVariant(variant).ok).toBe(true);
    expect(validateVariant(variant, scene.geometry).ok).toBe(false);
  });

  it('accepts a consistent variant against its geometry', () => {
    expect(validateVariant(scene.variant, scene.geometry).ok).toBe(true);
  });

  it('parseScene migrates then validates', () => {
    expect(parseScene(scene).ok).toBe(true);
    const future = parseScene({ schemaVersion: 99 });
    expect(future.ok).toBe(false);
    expect(!future.ok && future.issues[0]?.message).toMatch(/newer/);
  });
});
