import { validateScene } from '@hometwin/scene-schema';
import { describe, expect, it } from 'vitest';
import {
  addRoomWithFurniture,
  placeInRoom,
  rankAssets,
  type AssetLike,
  type DetectedPiece,
} from './furniture-proposals';
import { createHistory, execute, undo } from './history';
import { counterIds } from './ids';
import { composeScene, emptyGeometry, emptyVariant } from './scene';

const ASSETS: AssetLike[] = [
  { id: 'sofa-big', name: 'Big sofa', category: 'sofa', dimensions: { x: 2.4, y: 0.8, z: 0.95 } },
  { id: 'sofa-two', name: 'Two seater', category: 'sofa', dimensions: { x: 1.6, y: 0.8, z: 0.9 } },
  { id: 'sofa-tall', name: 'Tall', category: 'sofa', dimensions: { x: 1.6, y: 1.2, z: 0.9 } },
  { id: 'chair-1', name: 'Chair', category: 'chair', dimensions: { x: 0.5, y: 0.9, z: 0.5 } },
];

const piece = (over: Partial<DetectedPiece> = {}): DetectedPiece => ({
  category: 'sofa',
  position: [2, 0.5],
  rotationY: 0,
  size: { width: 1.7, depth: 0.9, height: 0.8 },
  confidence: 0.7,
  photoId: 'p0',
  ...over,
});

describe('rankAssets', () => {
  it('keeps the category and orders by closest width, then height', () => {
    expect(rankAssets(ASSETS, piece()).map((a) => a.id)).toEqual([
      'sofa-two',
      'sofa-tall',
      'sofa-big',
    ]);
    expect(rankAssets(ASSETS, piece({ size: { width: 2.5, depth: 1, height: 0.8 } }))[0]?.id).toBe(
      'sofa-big',
    );
    expect(rankAssets(ASSETS, piece({ category: 'bed' }))).toEqual([]);
  });
});

describe('placeInRoom', () => {
  const two = ASSETS[1] as AssetLike;

  it('rescales positions to the size the user confirmed', () => {
    const p = placeInRoom(
      piece({ position: [2, 2] }),
      two,
      { width: 6, depth: 3 },
      { width: 4, depth: 4 },
    );
    expect(p).toEqual({ x: 3, z: 1.5 });
  });

  it('keeps the rotated footprint inside the walls', () => {
    const p = placeInRoom(
      piece({ position: [0.1, 3.9] }),
      two,
      { width: 4, depth: 4 },
      { width: 4, depth: 4 },
    );
    expect(p.x).toBeCloseTo(0.8);
    expect(p.z).toBeCloseTo(4 - 0.45);
    const turned = placeInRoom(
      piece({ position: [0.1, 0.1], rotationY: Math.PI / 2 }),
      two,
      { width: 4, depth: 4 },
      { width: 4, depth: 4 },
    );
    expect(turned.x).toBeCloseTo(0.45);
    expect(turned.z).toBeCloseTo(0.8);
    // Wider than the room: centred.
    expect(
      placeInRoom(piece(), ASSETS[0] as AssetLike, { width: 2, depth: 4 }, { width: 2, depth: 4 })
        .x,
    ).toBe(1);
  });
});

describe('addRoomWithFurniture', () => {
  it('adds the room and the accepted pieces as one undo step with AI provenance', () => {
    const scene = composeScene(emptyGeometry('f0'), emptyVariant());
    const h0 = createHistory(scene);
    const cmd = addRoomWithFurniture({
      floorId: 'f0',
      name: 'Living',
      type: 'living',
      origin: { x: 10, z: 0 },
      width: 5,
      depth: 4,
      height: 2.7,
      proposed: { width: 5, depth: 4 },
      confidence: 0.6,
      pieces: [
        { piece: piece(), asset: ASSETS[1] as AssetLike },
        {
          piece: piece({
            category: 'chair',
            position: [4, 3],
            rotationY: Math.PI,
            confidence: 0.4,
          }),
          asset: ASSETS[3] as AssetLike,
        },
      ],
    });
    expect(cmd.label).toBe('Add Living with 2 pieces');
    const r = execute(h0, cmd, { ids: counterIds() });
    if (!r.ok) throw new Error(r.error);
    const s = r.history.present;
    expect(validateScene(s).ok).toBe(true);
    const room = s.geometry.floors[0].rooms[0];
    expect(room?.provenance).toEqual({ source: 'ai', reviewed: true, confidence: 0.6 });
    const items = s.variant.furniture;
    expect(items.map((i) => i.assetId)).toEqual(['sofa-two', 'chair-1']);
    expect(items[0]?.roomId).toBe(room?.id);
    expect(items[0]?.position).toEqual({ x: 12, y: 0, z: 0.5 });
    expect(items[0]?.provenance).toEqual({ source: 'ai', confidence: 0.7, reviewed: true });
    expect(items[1]?.position).toEqual({ x: 14, y: 0, z: 3 });
    expect(items[0]?.dimensions).toEqual(ASSETS[1]?.dimensions);
    // One undo removes everything.
    const back = undo(r.history);
    expect(back.present.variant.furniture).toEqual([]);
    expect(back.present.geometry.floors[0].rooms).toEqual([]);
  });

  it('labels a room without pieces like a plain room', () => {
    const cmd = addRoomWithFurniture({
      floorId: 'f0',
      name: 'Hall',
      type: 'hallway',
      origin: { x: 0, z: 0 },
      width: 2,
      depth: 3,
      height: 2.5,
      proposed: { width: 2, depth: 3 },
      confidence: 0.3,
      pieces: [],
    });
    expect(cmd.label).toBe('Add room Hall');
  });
});

describe('wall pieces from photos (M10)', () => {
  it('are placed at their catalogue mounting height', () => {
    const scene = composeScene(emptyGeometry('f0'), emptyVariant());
    const wallUnit: AssetLike = {
      id: 'kitchen-wall-60-white',
      name: 'Wall unit',
      category: 'kitchen',
      elevation: 1.45,
      dimensions: { x: 0.6, y: 0.72, z: 0.35 },
    };
    const r = execute(
      createHistory(scene),
      addRoomWithFurniture({
        floorId: 'f0',
        name: 'Kitchen',
        type: 'kitchen',
        origin: { x: 0, z: 0 },
        width: 4,
        depth: 3,
        height: 2.7,
        proposed: { width: 4, depth: 3 },
        confidence: 0.7,
        pieces: [
          { piece: piece({ category: 'kitchen', position: [1, 0.2] }), asset: wallUnit },
          { piece: piece(), asset: ASSETS[1] as AssetLike },
        ],
      }),
      { ids: counterIds() },
    );
    if (!r.ok) throw new Error(r.error);
    expect(r.history.present.variant.furniture.map((f) => f.position.y)).toEqual([1.45, 0]);
  });
});
