// Builds the shared fixtures used by the TS and Python test suites.
// Run with `node fixtures/build-fixtures.mjs`; output is committed.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const clone = (o) => JSON.parse(JSON.stringify(o));
const prov = { source: 'manual' };
const wall = (id, x1, z1, x2, z2, thickness) => ({
  id,
  start: { x: x1, z: z1 },
  end: { x: x2, z: z2 },
  thickness,
  height: 2.7,
  provenance: prov,
});
const room = (id, name, type, pts) => ({
  id,
  name,
  type,
  outline: pts.map(([x, z]) => ({ x, z })),
  ceilingHeight: 2.7,
  provenance: prov,
});

const threeRooms = {
  schemaVersion: 1,
  geometry: {
    schemaVersion: 1,
    floors: [
      {
        id: 'floor-0',
        name: 'Ground floor',
        level: 0,
        elevation: 0,
        rooms: [
          room('room-living', 'Living room', 'living', [
            [0, 0],
            [5, 0],
            [5, 4],
            [0, 4],
          ]),
          room('room-kitchen', 'Kitchen', 'kitchen', [
            [5, 0],
            [8, 0],
            [8, 4],
            [5, 4],
          ]),
          room('room-bedroom', 'Bedroom', 'bedroom', [
            [0, 4],
            [4, 4],
            [4, 7.5],
            [0, 7.5],
          ]),
        ],
        walls: [
          wall('w-south', 0, 0, 8, 0, 0.25),
          wall('w-east', 8, 0, 8, 4, 0.25),
          wall('w-north-a', 8, 4, 4, 4, 0.25),
          wall('w-bed-east', 4, 4, 4, 7.5, 0.25),
          wall('w-bed-north', 4, 7.5, 0, 7.5, 0.25),
          wall('w-west', 0, 7.5, 0, 0, 0.25),
          wall('w-living-kitchen', 5, 0, 5, 4, 0.1),
          wall('w-living-bedroom', 0, 4, 4, 4, 0.1),
        ],
        openings: [
          {
            id: 'o-window-living',
            wallId: 'w-south',
            kind: 'window',
            offset: 1.5,
            width: 1.2,
            height: 1.4,
            sillHeight: 0.9,
          },
          {
            id: 'o-door-kitchen',
            wallId: 'w-living-kitchen',
            kind: 'door',
            offset: 1.5,
            width: 0.8,
            height: 2.1,
            sillHeight: 0,
          },
          {
            id: 'o-door-bedroom',
            wallId: 'w-living-bedroom',
            kind: 'door',
            offset: 2.5,
            width: 0.8,
            height: 2.1,
            sillHeight: 0,
          },
          {
            id: 'o-front-door',
            wallId: 'w-west',
            kind: 'door',
            offset: 5.5,
            width: 0.9,
            height: 2.1,
            sillHeight: 0,
          },
        ],
      },
    ],
  },
  variant: {
    schemaVersion: 1,
    furniture: [
      {
        id: 'f-sofa',
        assetId: 'sofa-3-seat',
        floorId: 'floor-0',
        roomId: 'room-living',
        position: { x: 2.5, y: 0, z: 3.4 },
        rotationY: 3.141592653589793,
        scale: { x: 1, y: 1, z: 1 },
        dimensions: { x: 2.1, y: 0.85, z: 0.9 },
        provenance: prov,
      },
      {
        id: 'f-table',
        assetId: 'dining-table-4',
        floorId: 'floor-0',
        roomId: 'room-kitchen',
        position: { x: 6.5, y: 0, z: 2 },
        rotationY: 0,
        scale: { x: 1, y: 1, z: 1 },
        dimensions: { x: 1.2, y: 0.75, z: 0.8 },
        provenance: prov,
      },
      {
        id: 'f-bed',
        assetId: 'bed-double',
        floorId: 'floor-0',
        roomId: 'room-bedroom',
        position: { x: 2, y: 0, z: 6.45 },
        rotationY: 0,
        scale: { x: 1, y: 1, z: 1 },
        dimensions: { x: 1.6, y: 0.5, z: 2.0 },
        locked: false,
        provenance: prov,
      },
    ],
    materials: [
      { targetKind: 'roomFloor', targetId: 'room-living', materialId: 'oak-planks' },
      { targetKind: 'wall', targetId: 'w-south', materialId: 'white-plaster' },
    ],
  },
};

const minimal = {
  schemaVersion: 1,
  geometry: {
    schemaVersion: 1,
    floors: [
      { id: 'f0', name: 'Floor', level: 0, elevation: 0, rooms: [], walls: [], openings: [] },
    ],
  },
  variant: { schemaVersion: 1, furniture: [], materials: [] },
};

const withLayer = clone(minimal);
withLayer.geometry.layers = { 'devices.smart-home': { layerVersion: 1, data: { devices: [] } } };

// Invalid cases: each carries the issue code we expect validators to report.
const invalid = {};
const mut = (name, expect, fn) => {
  const d = clone(threeRooms);
  fn(d);
  invalid[name] = { expect, document: d };
};
mut('missing-variant', 'schema/required', (d) => {
  delete d.variant;
});
mut('wrong-version', 'schema/const', (d) => {
  d.schemaVersion = 2;
});
mut('negative-wall-height', 'schema/exclusiveMinimum', (d) => {
  d.geometry.floors[0].walls[0].height = -1;
});
mut('extra-property', 'schema/additionalProperties', (d) => {
  d.geometry.floors[0].rooms[0].colour = 'red';
});
mut('room-two-points', 'schema/minItems', (d) => {
  d.geometry.floors[0].rooms[0].outline.splice(2);
});
mut('bad-layer-name', 'schema/pattern', (d) => {
  d.geometry.layers = { 'Bad Name': { layerVersion: 1, data: {} } };
});
mut('unknown-wall', 'integrity/unknown-wall', (d) => {
  d.geometry.floors[0].openings[0].wallId = 'nope';
});
mut('duplicate-id', 'integrity/duplicate-id', (d) => {
  d.geometry.floors[0].walls[1].id = 'w-south';
});
mut('degenerate-wall', 'integrity/degenerate-wall', (d) => {
  d.geometry.floors[0].walls[0].end = { x: 0, z: 0 };
});
mut('opening-out-of-wall', 'integrity/opening-out-of-wall', (d) => {
  d.geometry.floors[0].openings[0].offset = 7.5;
});
mut('opening-taller-than-wall', 'integrity/opening-taller-than-wall', (d) => {
  d.geometry.floors[0].openings[0].sillHeight = 2;
});
mut('unknown-floor', 'integrity/unknown-floor', (d) => {
  d.variant.furniture[0].floorId = 'floor-9';
});
mut('unknown-room', 'integrity/unknown-room', (d) => {
  d.variant.furniture[0].roomId = 'room-x';
});
mut('material-unknown-wall', 'integrity/unknown-wall', (d) => {
  d.variant.materials[1].targetId = 'w-x';
});
mut('duplicate-furniture', 'integrity/duplicate-id', (d) => {
  d.variant.furniture[1].id = 'f-sofa';
});

// v2 (M6, ADR 0017): two floors joined by a U stair, an L-shaped living room, and a gable attic
// with knee walls, a ridge beam, rafters and a skylight; the stairwell is a void in the attic floor.
const flat = (h) => ({ planes: [{ a: 0, b: 0, c: h }], preset: { kind: 'flat', height: h } });
const roomV2 = (id, name, type, pts, ceiling, extra = {}) => ({
  id,
  name,
  type,
  outline: pts.map(([x, z]) => ({ x, z })),
  ceiling,
  provenance: prov,
  ...extra,
});
// Gable along X at z = 3 (house 6 m deep): knee walls (eaves) 1.0 m at z = 0 and z = 6, ridge 3.4 m;
// a flat third plane at 3.4 m caps nothing here but shows that extra planes only ever lower the ceiling.
const slope = (3.4 - 1.0) / 3;
const gable = {
  planes: [
    { a: 0, b: slope, c: 1.0 }, // rises from the z = 0 eave to the ridge
    { a: 0, b: -slope, c: 1.0 + 6 * slope }, // falls from the ridge to the z = 6 eave
  ],
  preset: {
    kind: 'gable',
    eaveHeight: 1.0,
    ridgeHeight: 3.4,
    ridgeAngle: 0,
    ridgeOffset: 0,
  },
};
const rafters = [0.5, 1.5, 2.5, 3.5, 4.5, 5.5].flatMap((x, i) => [
  {
    id: `beam-r${i}a`,
    start: { x, y: 1.0, z: 0 },
    end: { x, y: 3.4, z: 3 },
    width: 0.08,
    height: 0.16,
  },
  {
    id: `beam-r${i}b`,
    start: { x, y: 3.4, z: 3 },
    end: { x, y: 1.0, z: 6 },
    width: 0.08,
    height: 0.16,
  },
]);
const twoFloors = {
  schemaVersion: 2,
  geometry: {
    schemaVersion: 2,
    floors: [
      {
        id: 'floor-0',
        name: 'Ground floor',
        level: 0,
        elevation: 0,
        rooms: [
          roomV2(
            'room-living-l',
            'Living room',
            'living',
            [
              [0, 0],
              [6, 0],
              [6, 3],
              [3, 3],
              [3, 6],
              [0, 6],
            ],
            flat(2.7),
          ),
          roomV2(
            'room-hall',
            'Hall',
            'hallway',
            [
              [3, 3],
              [6, 3],
              [6, 6],
              [3, 6],
            ],
            flat(2.7),
          ),
        ],
        walls: [
          { ...wall('g-s', 0, 0, 6, 0, 0.3) },
          { ...wall('g-e', 6, 0, 6, 6, 0.3) },
          { ...wall('g-n', 6, 6, 0, 6, 0.3) },
          { ...wall('g-w', 0, 6, 0, 0, 0.3) },
          { ...wall('g-l1', 6, 3, 3, 3, 0.1) },
          { ...wall('g-l2', 3, 3, 3, 6, 0.1) },
        ],
        openings: [],
        stairs: [
          {
            id: 'stair-1',
            kind: 'u',
            toFloorId: 'floor-1',
            origin: { x: 4.0, z: 5.6 },
            rotation: 0,
            width: 0.9,
            run: 2.2,
            steps: 16,
            turn: 'right',
          },
        ],
      },
      {
        id: 'floor-1',
        name: 'Attic',
        level: 1,
        elevation: 2.95,
        rooms: [
          roomV2(
            'room-attic',
            'Attic bedroom',
            'bedroom',
            [
              [0, 0],
              [6, 0],
              [6, 6],
              [0, 6],
            ],
            { ...gable, planes: [...gable.planes, { a: 0, b: 0, c: 3.4 }] },
            {
              beams: [
                {
                  id: 'beam-ridge',
                  start: { x: 0, y: 3.4, z: 3 },
                  end: { x: 6, y: 3.4, z: 3 },
                  width: 0.16,
                  height: 0.24,
                },
                ...rafters,
              ],
              skylights: [
                { id: 'sky-1', center: { x: 2, z: 1.6 }, width: 0.78, length: 1.18, rotation: 0 },
              ],
            },
          ),
        ],
        walls: [
          { ...wall('a-s', 0, 0, 6, 0, 0.3), height: 3.4 },
          { ...wall('a-e', 6, 0, 6, 6, 0.3), height: 3.4 },
          { ...wall('a-n', 6, 6, 0, 6, 0.3), height: 3.4 },
          { ...wall('a-w', 0, 6, 0, 0, 0.3), height: 3.4 },
        ],
        openings: [],
        voids: [
          {
            id: 'void-stair',
            outline: [
              [3.4, 3.6],
              [5.6, 3.6],
              [5.6, 5.9],
              [3.4, 5.9],
            ].map(([x, z]) => ({ x, z })),
          },
        ],
      },
    ],
  },
  variant: { schemaVersion: 2, furniture: [], materials: [] },
};
const mut2 = (name, expect, fn) => {
  const d = clone(twoFloors);
  fn(d);
  invalid[name] = { expect, document: d };
};
mut2('v2-stair-unknown-floor', 'integrity/unknown-floor', (d) => {
  d.geometry.floors[0].stairs[0].toFloorId = 'floor-9';
});
mut2('v2-stair-same-floor', 'integrity/stair-to-same-floor', (d) => {
  d.geometry.floors[0].stairs[0].toFloorId = 'floor-0';
});
mut2('v2-duplicate-beam', 'integrity/duplicate-id', (d) => {
  d.geometry.floors[1].rooms[0].beams[1].id = 'beam-ridge';
});
mut2('v2-ceiling-without-planes', 'schema/minItems', (d) => {
  d.geometry.floors[0].rooms[0].ceiling.planes = [];
});
mut2('v2-skylight-too-big', 'schema/maximum', (d) => {
  d.geometry.floors[1].rooms[0].skylights[0].width = 9;
});
mut2('v2-ceiling-height-in-v2', 'schema/additionalProperties', (d) => {
  d.geometry.floors[0].rooms[0].ceilingHeight = 2.7;
});

mkdirSync(join(here, 'valid'), { recursive: true });
mkdirSync(join(here, 'invalid'), { recursive: true });
const write = (p, o) => writeFileSync(p, JSON.stringify(o, null, 2) + '\n');
write(join(here, 'valid', 'three-rooms.json'), threeRooms);
write(join(here, 'valid', 'minimal.json'), minimal);
write(join(here, 'valid', 'with-layer.json'), withLayer);
write(join(here, 'valid', 'v2-two-floors-attic.json'), twoFloors);
for (const [name, c] of Object.entries(invalid)) write(join(here, 'invalid', `${name}.json`), c);
console.log(`fixtures: 4 valid, ${Object.keys(invalid).length} invalid`);
