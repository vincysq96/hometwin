import { validateScene } from '@hometwin/scene-schema';
import { describe, expect, it } from 'vitest';
import { addFurniture, addRectRoom, batch, updateFurniture } from './commands';
import { createHistory, execute, undo } from './history';
import { counterIds } from './ids';
import { composeScene, emptyGeometry, emptyVariant } from './scene';
import { applyStyle, planStyle, styleReplacement, type StyleAsset, type StyleSpec } from './styles';

const ASSETS: StyleAsset[] = [
  {
    id: 'sofa-classic',
    name: 'Classic sofa',
    category: 'sofa',
    styles: ['classic'],
    dimensions: { x: 1.6, y: 0.8, z: 0.7 },
  },
  {
    id: 'sofa-scandi',
    name: 'Scandi sofa',
    category: 'sofa',
    styles: ['scandinavian'],
    dimensions: { x: 1.8, y: 0.8, z: 0.8 },
  },
  {
    id: 'sofa-scandi-xl',
    name: 'Big scandi sofa',
    category: 'sofa',
    styles: ['scandinavian'],
    dimensions: { x: 2.6, y: 0.9, z: 0.9 },
  },
  {
    id: 'sofa-minimal',
    name: 'Minimal sofa',
    category: 'sofa',
    styles: ['minimal'],
    dimensions: { x: 1.6, y: 0.8, z: 0.7 },
  },
  {
    id: 'chair-classic',
    name: 'Classic chair',
    category: 'chair',
    styles: ['classic'],
    dimensions: { x: 0.5, y: 0.9, z: 0.5 },
  },
  {
    id: 'mirror',
    name: 'Mirror',
    category: 'wall-decor',
    styles: ['classic'],
    placement: 'wall',
    dimensions: { x: 0.5, y: 0.7, z: 0.03 },
  },
];

const SCANDI: StyleSpec = {
  id: 'scandinavian',
  furniture: ['scandinavian', 'minimal'],
  floor: { default: 'floor-oak-light', wet: 'floor-tiles' },
  walls: 'paint-white',
};

function scene() {
  const ctx = { ids: counterIds() };
  const h0 = createHistory(composeScene(emptyGeometry('f0'), emptyVariant()));
  const furnish = (assetId: string, x: number) => {
    const a = ASSETS.find((v) => v.id === assetId) as StyleAsset;
    return addFurniture({
      assetId,
      floorId: 'f0',
      position: { x, y: 0, z: 1 },
      dimensions: a.dimensions,
      label: a.name,
    });
  };
  const r = execute(
    h0,
    batch('setup', [
      addRectRoom({
        floorId: 'f0',
        name: 'Living',
        type: 'living',
        origin: { x: 0, z: 0 },
        width: 5,
        depth: 4,
        height: 2.7,
      }),
      addRectRoom({
        floorId: 'f0',
        name: 'Bath',
        type: 'bathroom',
        origin: { x: 6, z: 0 },
        width: 2,
        depth: 2,
        height: 2.5,
      }),
      furnish('sofa-classic', 1),
      furnish('chair-classic', 2),
      furnish('sofa-scandi', 3),
      furnish('mirror', 4),
    ]),
    ctx,
  );
  if (!r.ok) throw new Error(r.error);
  return { h: r.history, ctx };
}

describe('styleReplacement', () => {
  it('prefers the first style tag, then the closest size, within the same category and placement', () => {
    const classic = ASSETS[0] as StyleAsset;
    expect(styleReplacement(classic, classic.dimensions, SCANDI, ASSETS)?.id).toBe('sofa-scandi');
    expect(styleReplacement(classic, { x: 2.5, y: 0.9, z: 0.9 }, SCANDI, ASSETS)?.id).toBe(
      'sofa-scandi-xl',
    );
    expect(
      styleReplacement(classic, classic.dimensions, { furniture: ['minimal'] }, ASSETS)?.id,
    ).toBe('sofa-minimal');
    expect(
      styleReplacement(ASSETS[4] as StyleAsset, { x: 0.5, y: 0.9, z: 0.5 }, SCANDI, ASSETS),
    ).toBeUndefined();
  });
});

describe('planStyle / applyStyle', () => {
  it('plans finishes for every room and wall (wet rooms get the wet floor) and model swaps', () => {
    const { h } = scene();
    const plan = planStyle(h.present, SCANDI, ASSETS, true);
    expect(plan.floors).toBe(2);
    expect(plan.walls).toBe(8);
    const floors = plan.materials
      .filter((m) => m.targetKind === 'roomFloor')
      .map((m) => m.materialId);
    expect(floors).toEqual(['floor-oak-light', 'floor-tiles']);
    expect(
      plan.materials
        .filter((m) => m.targetKind === 'wall')
        .every((m) => m.materialId === 'paint-white'),
    ).toBe(true);
    // Classic sofa → scandi sofa; the classic chair has no scandi model; the scandi sofa and the
    // mirror (no wall-decor in the style) stay.
    expect(plan.swaps.map((s) => [s.from, s.to])).toEqual([['sofa-classic', 'sofa-scandi']]);
    expect(plan.kept).toBe(3);
    expect(planStyle(h.present, SCANDI, ASSETS, false).swaps).toEqual([]);
  });

  it('applies everything as one undoable step, keeping positions, ids and typed labels', () => {
    const { h, ctx } = scene();
    const sofaId = h.present.variant.furniture[0]?.id as string;
    const chairId = h.present.variant.furniture[1]?.id as string;
    // The user renamed the chair: a typed label must survive (here the chair is not swapped, so
    // rename the sofa instead to exercise the rule).
    const renamed = execute(h, updateFurniture(sofaId, { label: 'Grandma sofa' }), ctx);
    if (!renamed.ok) throw new Error(renamed.error);
    const before = renamed.history.present;
    const plan = planStyle(before, SCANDI, ASSETS, true);
    const r = execute(renamed.history, applyStyle(plan, ASSETS), ctx);
    if (!r.ok) throw new Error(r.error);
    const s = r.history.present;
    expect(validateScene(s).ok).toBe(true);
    expect(s.variant.styleId).toBe('scandinavian');
    expect(s.variant.materials).toHaveLength(10);
    const sofa = s.variant.furniture.find((f) => f.id === sofaId);
    expect(sofa?.assetId).toBe('sofa-scandi');
    expect(sofa?.dimensions).toEqual({ x: 1.8, y: 0.8, z: 0.8 });
    expect(sofa?.position).toEqual(before.variant.furniture[0]?.position);
    expect(sofa?.label).toBe('Grandma sofa');
    expect(s.variant.furniture.find((f) => f.id === chairId)?.assetId).toBe('chair-classic');
    expect(undo(r.history).present).toBe(before);
  });

  it('a label equal to the old model name follows the new model; locked pieces never change', () => {
    const { h, ctx } = scene();
    const [sofa] = h.present.variant.furniture;
    const plan = planStyle(h.present, SCANDI, ASSETS, true);
    const r = execute(h, applyStyle(plan, ASSETS), ctx);
    if (!r.ok) throw new Error(r.error);
    expect(r.history.present.variant.furniture[0]?.label).toBe('Scandi sofa');

    const locked = execute(h, updateFurniture(sofa?.id as string, { locked: true }), ctx);
    if (!locked.ok) throw new Error(locked.error);
    expect(planStyle(locked.history.present, SCANDI, ASSETS, true).swaps).toEqual([]);
  });

  it('keeps ceiling assignments and replaces previous floor and wall finishes', () => {
    const { h, ctx } = scene();
    const roomId = h.present.geometry.floors[0].rooms[0]?.id as string;
    const withCeiling = {
      ...h.present,
      variant: {
        ...h.present.variant,
        materials: [
          { targetKind: 'roomCeiling' as const, targetId: roomId, materialId: 'paint-white' },
          { targetKind: 'roomFloor' as const, targetId: roomId, materialId: 'old' },
        ],
      },
    };
    const plan = planStyle(withCeiling, SCANDI, ASSETS, false);
    expect(plan.materials.filter((m) => m.targetKind === 'roomCeiling')).toHaveLength(1);
    expect(plan.materials.some((m) => m.materialId === 'old')).toBe(false);
    expect(applyStyle(plan, ASSETS).run(withCeiling, ctx).variant.materials).toEqual(
      plan.materials,
    );
  });
});
