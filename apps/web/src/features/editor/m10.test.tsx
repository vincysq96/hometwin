import {
  addOpening,
  addRectRoom,
  gableCeiling,
  roofFaces,
  shedCeiling,
  updateRoom,
} from '@hometwin/editor-core';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { roofSolid, roofSurfaces } from '../viewer/structure3d';
import { EditorProvider } from './context';
import { localisedPieces } from './PhotosPanel';
import { PlanView } from './PlanView';
import { PropertiesPanel } from './PropertiesPanel';
import type { EditorStore } from './store';
import { makeStore } from './testing';

let store: EditorStore;
const label = (i: { label?: string; assetId: string }) => i.label ?? i.assetId;
const floor = () => store.getState().history.present.geometry.floors[0];
const room = () => floor().rooms[0];

function renderWith(ui: React.ReactNode) {
  return render(
    <EditorProvider store={store} catalog={new Map()}>
      {ui}
    </EditorProvider>,
  );
}

beforeEach(() => {
  store = makeStore();
  store.getState().dispatch(
    addRectRoom({
      floorId: 'f0',
      name: 'Attic',
      type: 'bedroom',
      origin: { x: 0, z: 0 },
      width: 5,
      depth: 4,
      height: 2.7,
    }),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('openings under a sloped ceiling (M10)', () => {
  it('warns about an opening left above the slope and fits it on request', async () => {
    const west = floor().walls.find((w) => w.start.x === 0 && w.end.x === 0);
    store.getState().dispatch(
      addOpening({
        wallId: west?.id ?? '',
        kind: 'window',
        offset: 1.5,
        width: 1,
        height: 1.2,
        sillHeight: 0.9,
      }),
    );
    // The ceiling comes down to 1.2 m on this side afterwards.
    const r = room();
    store
      .getState()
      .dispatch(updateRoom(r?.id ?? '', { ceiling: shedCeiling(r?.outline ?? [], 1.2, 2.7, 0) }));
    renderWith(<PropertiesPanel labelFor={label} />);
    await userEvent.click(screen.getByRole('button', { name: 'Window 1.00 m' }));
    expect(screen.getByRole('alert')).toHaveTextContent('goes above the sloped ceiling');
    await userEvent.click(screen.getByRole('button', { name: 'Fit under the ceiling' }));
    const o = floor().openings[0];
    expect((o?.sillHeight ?? 0) + (o?.height ?? 0)).toBeCloseTo(1.15);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByTestId('opening-limit')).toHaveTextContent('1.15');
  });
});

describe('snapping while drawing a room (M10)', () => {
  const rect = { left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600, x: 0, y: 0 };
  beforeEach(() => {
    vi.spyOn(SVGSVGElement.prototype, 'getBoundingClientRect').mockReturnValue(rect as DOMRect);
  });

  /** Plan point → client pixel, from the SVG's viewBox (preserveAspectRatio meet). */
  const client = (svg: Element, x: number, z: number) => {
    const [vx = 0, vz = 0, vw = 1, vh = 1] = (svg.getAttribute('viewBox') ?? '')
      .split(/\s+/)
      .map(Number);
    const scale = Math.min(rect.width / vw, rect.height / vh);
    const ox = (rect.width - vw * scale) / 2;
    const oy = (rect.height - vh * scale) / 2;
    return { clientX: ox + (x - vx) * scale, clientY: oy + (z - vz) * scale, pointerId: 1 };
  };

  it('catches corners and walls, shows guides, and lets Alt place freely', () => {
    store.getState().setTool('room');
    renderWith(<PlanView labelFor={label} />);
    const svg = screen.getByRole('img', { name: 'Floor plan' });
    fireEvent.pointerMove(svg, client(svg, 5.08, 0.06));
    expect(screen.getByTestId('snap-corner')).toBeInTheDocument();
    fireEvent.pointerMove(svg, { ...client(svg, 5.08, 0.06), altKey: true });
    expect(screen.queryByTestId('snap-corner')).not.toBeInTheDocument();

    // A room east of the first one, clicked roughly: its corners land on the shared wall.
    fireEvent.pointerDown(svg, client(svg, 5.08, 0.06));
    fireEvent.pointerDown(svg, client(svg, 8.01, 0.1));
    // Heading south from (8, 0): the right-angle guide shows.
    fireEvent.pointerMove(svg, client(svg, 8.06, 2));
    expect(screen.getAllByTestId('snap-guide').length).toBeGreaterThan(0);
    fireEvent.pointerDown(svg, client(svg, 8.04, 3.98));
    fireEvent.pointerDown(svg, client(svg, 5.1, 3.93)); // the existing corner (5, 4)
    fireEvent.pointerDown(svg, client(svg, 5.08, 0.06)); // close on the first corner
    const added = floor().rooms[1];
    expect(added?.outline).toEqual([
      { x: 5, z: 0 },
      { x: 8, z: 0 },
      { x: 8, z: 4 },
      { x: 5, z: 4 },
    ]);
  });
});

describe('roof (M10)', () => {
  it('builds a closed slab per roof plane', () => {
    const r = room();
    store
      .getState()
      .dispatch(updateRoom(r?.id ?? '', { ceiling: gableCeiling(r?.outline ?? [], 1, 3.2, 0) }));
    const geometry = store.getState().history.present.geometry;
    const faces = roofFaces(geometry, floor());
    expect(faces).toHaveLength(2);
    const face = faces[0];
    if (!face) throw new Error('face');
    const solid = roofSolid(face, 0);
    const n = face.outline.length;
    // Underside and top (n − 2 triangles each) and two triangles per edge.
    expect(solid?.indices).toHaveLength(3 * (2 * (n - 2) + 2 * n));
    const ys = solid?.positions.filter((_, i) => i % 3 === 1) ?? [];
    expect(Math.max(...ys)).toBeCloseTo(3.2 + face.thickness, 2);
    expect(roofSurfaces(geometry, floor())).toHaveLength(2);
  });
});

describe('pieces from photos (M10)', () => {
  it('are named in the app language', () => {
    const piece = {
      category: 'kitchen',
      position: [1, 1] as [number, number],
      rotationY: 0,
      size: { width: 0.6, depth: 0.62, height: 0.9 },
      confidence: 0.8,
      photoId: 'p0',
    };
    const asset = {
      id: 'kitchen-base-60-white',
      name: 'Base unit 60, white',
      names: { it: 'Base 60, bianco' },
      category: 'kitchen',
      dimensions: { x: 0.6, y: 0.9, z: 0.62 },
    };
    expect(localisedPieces([{ piece, asset }], 'it')[0]?.asset.name).toBe('Base 60, bianco');
    expect(localisedPieces([{ piece, asset }], 'en')[0]?.asset.name).toBe('Base unit 60, white');
  });
});
