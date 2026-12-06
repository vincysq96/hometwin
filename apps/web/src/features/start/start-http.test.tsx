import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { configureApiClient, setCsrfToken } from '../../lib/api';
import { FreehandCanvas } from './FreehandCanvas';
import './StartPage'; // registers the wizard's strings
import { httpStartApi } from './start-api';

describe('httpStartApi (real request shapes)', () => {
  const requests: Request[] = [];
  beforeAll(() => {
    configureApiClient();
    setCsrfToken('tok');
  });
  afterEach(() => {
    requests.length = 0;
    vi.unstubAllGlobals();
  });

  function serve(body: unknown) {
    vi.stubGlobal(
      'fetch',
      vi.fn((req: Request) => {
        requests.push(req);
        return Promise.resolve(
          new Response(JSON.stringify(body), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }),
    );
  }

  it('reads the feature flags', async () => {
    serve({ planModel: true });
    expect(await httpStartApi.features()).toEqual({ planModel: true });
    expect(new URL(requests[0]?.url ?? '').pathname).toBe('/api/v1/features');
  });

  it('creates a home, uploads the drawing and starts the reading', async () => {
    serve({ id: 'x' });
    await httpStartApi.createHome('Flat');
    await httpStartApi.uploadDrawing('h1', new File(['x'], 'p.png', { type: 'image/png' }));
    await httpStartApi.readDrawing('h1', 'p1', true);
    await httpStartApi.job('j1');
    expect(requests.map((r) => `${r.method} ${new URL(r.url).pathname}`)).toEqual([
      'POST /api/v1/homes',
      'POST /api/v1/homes/h1/photos',
      'POST /api/v1/homes/h1/plan-readings',
      'GET /api/v1/reconstructions/j1',
    ]);
    expect(await requests[2]?.json()).toEqual({ photoId: 'p1', useModel: true });
    expect(requests[2]?.headers.get('X-CSRF-Token')).toBe('tok');
  });
});

describe('freehand sheet', () => {
  it('records strokes from pointer moves, undoes and clears them', () => {
    // jsdom has no layout: an empty box maps the screen 1:1 onto the sheet.
    const onDone = vi.fn();
    render(<FreehandCanvas onDone={onDone} />);
    const sheet = screen.getByRole('img', { name: 'Drawing sheet' });
    sheet.setPointerCapture = vi.fn();
    const stroke = (pts: [number, number][]) => {
      const [first, ...rest] = pts;
      fireEvent.pointerDown(sheet, { clientX: first?.[0], clientY: first?.[1], pointerId: 1 });
      for (const [x, y] of rest) fireEvent.pointerMove(sheet, { clientX: x, clientY: y });
      fireEvent.pointerUp(sheet);
    };
    stroke([
      [100, 100],
      [400, 100],
    ]);
    stroke([
      [400, 100],
      [400, 400],
    ]);
    stroke([[10, 10]]); // a dot is not a stroke
    expect(screen.getByText('2 strokes')).toBeInTheDocument();
    stroke([
      [400, 400],
      [100, 400],
      [100, 100],
    ]);
    fireEvent.click(screen.getByRole('button', { name: "I'm done" }));
    expect(onDone).toHaveBeenCalledTimes(1);
    const strokes = onDone.mock.calls[0]?.[0] as unknown[][];
    expect(strokes).toHaveLength(3);
    expect(strokes[2]).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Undo stroke' }));
    expect(screen.getByText('2 strokes')).toBeInTheDocument();
    fireEvent.pointerDown(sheet, { clientX: 5, clientY: 5, pointerId: 1 });
    fireEvent.pointerCancel(sheet);
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(screen.getByText('0 strokes')).toBeInTheDocument();
  });
});
