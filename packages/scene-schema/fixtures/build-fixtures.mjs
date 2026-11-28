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

mkdirSync(join(here, 'valid'), { recursive: true });
mkdirSync(join(here, 'invalid'), { recursive: true });
const write = (p, o) => writeFileSync(p, JSON.stringify(o, null, 2) + '\n');
write(join(here, 'valid', 'three-rooms.json'), threeRooms);
write(join(here, 'valid', 'minimal.json'), minimal);
write(join(here, 'valid', 'with-layer.json'), withLayer);
for (const [name, c] of Object.entries(invalid)) write(join(here, 'invalid', `${name}.json`), c);
console.log(`fixtures: 3 valid, ${Object.keys(invalid).length} invalid`);
