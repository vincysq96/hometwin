import { validateScene } from '@hometwin/scene-schema';
import sampleScene from '@hometwin/scene-schema/fixtures/valid/three-rooms.json';
import attic from '@hometwin/scene-schema/fixtures/valid/v2-two-floors-attic.json';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeSceneApi } from '../editor/testing';
import HomeThumb from './HomeThumb';
import { isoThumb, project } from './iso-thumb';
import Tour from './Tour';
import { tourDone } from './tour-state';

const geometry = (doc: unknown) => {
  const r = validateScene(doc);
  if (!r.ok) throw new Error('fixture');
  return r.value.geometry;
};

describe('isometric thumbnail', () => {
  it('projects the viewer side (+x, +z) downwards and keeps up as up', () => {
    expect(project(0, 0, 0)).toEqual([0, 0]);
    const [u, v] = project(1, 0, 1);
    expect(u).toBeCloseTo(0);
    expect(v).toBeGreaterThan(0);
    expect(project(0, 1, 0)[1]).toBe(-1);
  });

  it('draws plinth, floors, wall sides and one cap per wall, in that order', () => {
    const g = geometry(sampleScene);
    const { polys, viewBox } = isoThumb(g);
    const floor = g.floors[0];
    const kinds = polys.map((p) => p.kind);
    expect(kinds.filter((k) => k === 'floor')).toHaveLength(floor.rooms.length);
    expect(kinds.filter((k) => k === 'wall-cap')).toHaveLength(floor.walls.length);
    // Painter's order: all plinth before floors, floors before walls.
    const firstWall = kinds.findIndex((k) => k.startsWith('wall'));
    expect(kinds.lastIndexOf('floor')).toBeLessThan(firstWall);
    expect(kinds.lastIndexOf('plinth-side')).toBeLessThan(kinds.indexOf('floor'));
    // Only the sides facing the viewer: at most two per wall box (one long side, one end).
    expect(kinds.filter((k) => k === 'wall-side').length).toBeLessThanOrEqual(
      2 * floor.walls.length,
    );
    expect(viewBox[2]).toBeGreaterThan(0);
    expect(viewBox[3]).toBeGreaterThan(0);
  });

  it('cuts walls at the given height and uses the lowest floor', () => {
    const g = geometry(attic);
    const low = isoThumb(g, { cut: 0.5 });
    const high = isoThumb(g, { cut: 2 });
    const top = (polys: typeof low.polys) =>
      Math.min(
        ...polys.filter((p) => p.kind === 'wall-cap').flatMap((p) => p.points.map(([, v]) => v)),
      );
    expect(top(high.polys)).toBeLessThan(top(low.polys)); // higher walls reach further up
    const lowest = g.floors.reduce((a, b) => (b.elevation < a.elevation ? b : a));
    expect(low.polys.filter((p) => p.kind === 'floor')).toHaveLength(lowest.rooms.length);
  });
});

describe('first-run tour', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('walks through three steps and is not shown again', async () => {
    const { unmount } = render(<Tour />);
    expect(screen.getByRole('region', { name: 'Welcome to HomeTwin' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Step 2 of 3', { exact: false })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    await userEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(screen.queryByRole('region')).toBeNull();
    expect(tourDone()).toBe(true);
    unmount();
    render(<Tour />);
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('can be skipped at once', async () => {
    render(<Tour />);
    await userEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(screen.queryByRole('region')).toBeNull();
    expect(tourDone()).toBe(true);
  });
});

describe('gallery thumbnail', () => {
  let observed: ((entries: { isIntersecting: boolean }[]) => void) | undefined;
  beforeEach(() => {
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(cb: (entries: { isIntersecting: boolean }[]) => void) {
          observed = cb;
        }
        observe() {}
        disconnect() {}
      },
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('loads the home only once its card is in view', async () => {
    const api = new FakeSceneApi();
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <HomeThumb homeId="h1" api={api} />
      </QueryClientProvider>,
    );
    expect(container.querySelector('.thumb')).not.toBeNull();
    expect(api.calls).toEqual([]);
    act(() => {
      observed?.([{ isIntersecting: true }]);
    });
    await waitFor(() => {
      expect(api.calls).toEqual(['loadGeometry']);
    });
  });
});
