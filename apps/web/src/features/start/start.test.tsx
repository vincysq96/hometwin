import type { ReconstructionOut } from '@hometwin/api-client';
import { emptyGeometry, interpretSketch, type Seg } from '@hometwin/editor-core';
import { validateGeometry, type HomeGeometry } from '@hometwin/scene-schema';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
/* eslint-disable @typescript-eslint/unbound-method -- vi.fn() mocks do not use `this` */
import type { SceneApi } from '../editor/persistence';
import { drawingPicture, isPdf, MAX_DRAWING_BYTES } from './drawing-file';
import { readPlanResult } from './plan-result';
import { pendingQuestions, questionKey, SketchReview } from './SketchReview';
import StartPage, { proposalFromStrokes } from './StartPage';
import { buildHome, waitForJob, type StartApi } from './start-api';

// A 300 × 200 drawing: living 4×4 m on the left, kitchen and bathroom stacked on the right,
// a door gap in the wall between living and kitchen (50 px per metre).
type Raw = [number, number, number, number];
const H = (x1: number, x2: number, y: number): Raw => [x1, y, x2, y];
const V = (x: number, y1: number, y2: number): Raw => [x, y1, x, y2];
const FLAT = [
  H(0, 300, 0),
  H(0, 300, 200),
  V(0, 0, 200),
  V(300, 0, 200),
  V(200, 0, 40),
  V(200, 80, 200),
  H(200, 300, 100),
];
const segs = (raw: Raw[]): Seg[] =>
  raw.map(([x1, y1, x2, y2]) => ({ a: { x: x1, z: y1 }, b: { x: x2, z: y2 } }));

const result = (over: Record<string, unknown> = {}) => ({
  version: 2,
  kind: 'plan',
  sheet: { width: 320, height: 220 },
  toPicture: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  paperFound: false,
  segments: FLAT,
  marks: [],
  warnings: [],
  model: null,
  modelStatus: 'off',
  ...over,
});

const job = (over: Partial<ReconstructionOut> = {}): ReconstructionOut => ({
  id: 'j1',
  homeId: 'h1',
  status: 'queued',
  stage: 'queued',
  progress: 0,
  result: null,
  error: null,
  createdAt: '2026-12-05T10:00:00Z',
  updatedAt: '2026-12-05T10:00:00Z',
  ...over,
});

function fakeScenes() {
  const saved: HomeGeometry[] = [];
  const api: SceneApi = {
    loadGeometry: vi.fn(() => Promise.resolve({ geometry: emptyGeometry(), version: 1 })),
    loadVariant: vi.fn(),
    listVariants: vi.fn(() => Promise.resolve([])),
    saveGeometry: vi.fn((_h: string, g: HomeGeometry) => {
      saved.push(g);
      return Promise.resolve({ version: 2 });
    }),
    saveLayout: vi.fn(),
    createVariant: vi.fn(),
  };
  return { api, saved };
}

function fakeApi(over: Partial<StartApi> = {}) {
  const scenes = fakeScenes();
  const api: StartApi = {
    features: vi.fn(() => Promise.resolve({ planModel: false })),
    createHome: vi.fn(() => Promise.resolve({ id: 'h1' })),
    uploadDrawing: vi.fn(() => Promise.resolve({ id: 'p1' })),
    readDrawing: vi.fn(() => Promise.resolve(job({ status: 'succeeded', result: result() }))),
    job: vi.fn(() => Promise.resolve(job({ status: 'succeeded', result: result() }))),
    scenes: scenes.api,
    ...over,
  };
  return { api, saved: scenes.saved };
}

function renderStart(api: StartApi) {
  const router = createMemoryRouter(
    [
      { path: '/start', element: <StartPage api={api} /> },
      { path: '/homes/:id', element: <p>editor open</p> },
    ],
    { initialEntries: ['/start'] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

describe('plan result from the worker', () => {
  it('reads strokes, sheet and a model reading, dropping odd entries', () => {
    const r = readPlanResult(
      result({
        modelStatus: 'used',
        model: {
          rooms: [
            {
              name: ' Cucina ',
              outline: [
                { x: 0, z: 0 },
                { x: 10, z: 0 },
                { x: 10, z: 10 },
              ],
            },
            { outline: [{ x: 0, z: 0 }] },
          ],
          dimensions: [
            { metres: 4, a: { x: 0, z: 0 }, b: { x: 200, z: 0 } },
            { metres: 400, a: { x: 0, z: 0 }, b: { x: 200, z: 0 } },
          ],
          openings: [
            { kind: 'door', at: { x: 200, z: 60 } },
            { kind: 'hatch', at: { x: 1, z: 1 } },
          ],
        },
      }),
    );
    expect(r.input.segments).toHaveLength(7);
    expect(r.input.segments[0]).toEqual({ a: { x: 0, z: 0 }, b: { x: 300, z: 0 } });
    expect(r.input.model?.rooms).toEqual([
      {
        name: 'Cucina',
        outline: [
          { x: 0, z: 0 },
          { x: 10, z: 0 },
          { x: 10, z: 10 },
        ],
      },
    ]);
    expect(r.input.model?.dimensions).toHaveLength(1);
    expect(r.input.model?.openings).toEqual([{ kind: 'door', at: { x: 200, z: 60 } }]);
    expect(r.modelStatus).toBe('used');
  });

  it('refuses anything that is not a plan reading', () => {
    expect(() => readPlanResult(null)).toThrow();
    expect(() => readPlanResult({ ...result(), kind: 'rooms' })).toThrow();
    expect(() => readPlanResult(result({ segments: [[0, 0, 'x', 1]] }))).toThrow();
    expect(readPlanResult(result({ model: 'nope' })).input.model).toBeUndefined();
  });
});

describe('drawing file', () => {
  const file = (name: string, type: string, size = 10) =>
    new File([new Uint8Array(size)], name, { type });

  it('passes images through and renders PDFs', async () => {
    const img = file('plan.jpg', 'image/jpeg');
    expect(await drawingPicture(img)).toBe(img);
    const png = file('plan.png', 'image/png');
    const render = vi.fn(() => Promise.resolve(png));
    expect(await drawingPicture(file('plan.pdf', ''), render)).toBe(png);
    expect(isPdf(file('x.PDF', ''))).toBe(true);
  });

  it('explains what is wrong with a file', async () => {
    const code = async (f: File, render?: (f: File) => Promise<File>) =>
      drawingPicture(f, render).catch((e: unknown) => (e as { code: string }).code);
    expect(await code(file('a.txt', 'text/plain'))).toBe('type');
    expect(await code(file('a.jpg', 'image/jpeg', MAX_DRAWING_BYTES + 1))).toBe('too-big');
    expect(
      await code(file('a.pdf', 'application/pdf'), () => Promise.reject(new Error('broken'))),
    ).toBe('pdf');
  });
});

describe('start api helpers', () => {
  it('polls until the job ends', async () => {
    const seen: string[] = [];
    const api = fakeApi({
      job: vi
        .fn()
        .mockResolvedValueOnce(job({ status: 'running', stage: 'lines', progress: 50 }))
        .mockResolvedValueOnce(job({ status: 'succeeded', stage: 'done', progress: 100 })),
    }).api;
    const done = await waitForJob(api, job(), (j) => seen.push(j.stage), { intervalMs: 1 });
    expect(done.status).toBe('succeeded');
    expect(seen).toEqual(['queued', 'lines', 'done']);
    await expect(
      waitForJob(api, job({ status: 'running' }), () => {}, { intervalMs: 1, timeoutMs: -1 }),
    ).rejects.toThrow('too long');
  });

  it('builds the drawing on the first floor and saves a valid geometry', async () => {
    const { api, saved } = fakeScenes();
    const p = interpretSketch({ segments: segs(FLAT) });
    const { sketchCommand } = await import('@hometwin/editor-core');
    await buildHome(api, 'h1', (floorId) => sketchCommand(p, { floorId }));
    expect(api.saveGeometry).toHaveBeenCalledWith('h1', saved[0], 1);
    const g = validateGeometry(saved[0]);
    expect(g.ok).toBe(true);
    expect(saved[0]?.floors[0]?.rooms).toHaveLength(3);
  });
});

describe('freehand drawing', () => {
  it('reads wobbly strokes as rooms', () => {
    const wobble = (pts: [number, number][]) =>
      pts.flatMap(([x, z], i) => {
        const next = pts[i + 1];
        if (!next) return [{ x, z }];
        return Array.from({ length: 10 }, (_, k) => ({
          x: x + ((next[0] - x) * k) / 10 + (k % 2 ? 1.5 : -1.5),
          z: z + ((next[1] - z) * k) / 10 + (k % 3 ? 1 : -1),
        }));
      });
    const p = proposalFromStrokes([
      wobble([
        [100, 100],
        [700, 100],
        [700, 500],
        [100, 500],
        [100, 100],
      ]),
      wobble([
        [400, 100],
        [400, 500],
      ]),
    ]);
    expect(p.rooms).toHaveLength(2);
    // Unnamed rooms get a placeholder in the user's language.
    expect(p.rooms.map((r) => r.name).sort()).toEqual(['Room 1', 'Room 2']);
  });
});

describe('review', () => {
  it('asks one question at a time and lets the user skip', async () => {
    const proposal = interpretSketch({ segments: segs(FLAT) });
    const onChange = vi.fn();
    render(
      <SketchReview proposal={proposal} onChange={onChange} onBuild={vi.fn()} building={false} />,
    );
    expect(screen.getByRole('heading', { name: 'Here is what I understood' })).toBeInTheDocument();
    expect(screen.getByText(/I found 3 rooms/)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Preview of the plan/ })).toBeInTheDocument();
    // First the scale: one measurement sizes everything.
    const length = screen.getByLabelText('How long is the highlighted wall, in metres?');
    await userEvent.clear(length);
    await userEvent.type(length, '4,00'); // the longest outside wall: the living room's 4 m
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    const answered = onChange.mock.calls[0]?.[0] as typeof proposal;
    expect(answered.scale).toEqual({ metresPerUnit: 0.02, source: 'user' });
    // Skipping moves on to the next question without changing the proposal.
    await userEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(screen.getByText('At the highlighted spot there is…')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Skip the questions' }));
    expect(screen.getByText(/No more questions/)).toBeInTheDocument();
    expect(screen.getByText(/openings? not confirmed: I add/)).toBeInTheDocument();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('keeps track of skipped questions by subject', () => {
    const p = interpretSketch({ segments: segs(FLAT) });
    const [first] = p.questions;
    if (!first) throw new Error('expected a question');
    expect(pendingQuestions(p, new Set([questionKey(first)]))).toHaveLength(p.questions.length - 1);
  });

  it('says so when no room was found', () => {
    const p = interpretSketch({ segments: segs([H(0, 100, 0)]) });
    render(<SketchReview proposal={p} onChange={vi.fn()} onBuild={vi.fn()} building={false} />);
    expect(screen.getByRole('alert')).toHaveTextContent('I found no closed rooms');
    expect(screen.getByRole('button', { name: 'Create the home' })).toBeDisabled();
  });
});

describe('guided start', () => {
  it('reads an uploaded drawing, asks, and builds the home', async () => {
    const { api, saved } = fakeApi({
      readDrawing: vi.fn(() => Promise.resolve(job())),
      job: vi.fn(() =>
        Promise.resolve(job({ status: 'succeeded', stage: 'done', result: result() })),
      ),
    });
    const router = renderStart(api);
    const name = screen.getByLabelText('Home name');
    await userEvent.clear(name);
    await userEvent.type(name, 'Flat');
    expect(screen.getByRole('radio', { name: /I have a floor plan/ })).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    // The model option is hidden when the installation has none.
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    await userEvent.upload(
      screen.getByLabelText('Choose the floor plan'),
      new File([new Uint8Array(4)], 'plan.jpg', { type: 'image/jpeg' }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Read the floor plan' }));
    expect(await screen.findByText(/I found 3 rooms/, {}, { timeout: 3000 })).toBeInTheDocument();
    expect(api.createHome).toHaveBeenCalledWith('Flat');
    expect(api.readDrawing).toHaveBeenCalledWith('h1', 'p1', false);
    await userEvent.click(screen.getByRole('button', { name: 'Skip the questions' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create the home' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/homes/h1');
    });
    expect(saved[0]?.floors[0]?.walls.length).toBeGreaterThan(5);
  });

  it('asks before the drawing goes to the external model, and reports its failure', async () => {
    const { api } = fakeApi({
      features: vi.fn(() => Promise.resolve({ planModel: true })),
      readDrawing: vi.fn(() =>
        Promise.resolve(job({ status: 'succeeded', result: result({ modelStatus: 'busy' }) })),
      ),
    });
    renderStart(api);
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    const consent = await screen.findByRole('checkbox', { name: /external vision model/ });
    expect(consent).not.toBeChecked();
    expect(screen.getByText(/sent to an external service/)).toBeInTheDocument();
    await userEvent.click(consent);
    await userEvent.upload(
      screen.getByLabelText('Choose the floor plan'),
      new File([new Uint8Array(4)], 'plan.png', { type: 'image/png' }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Read the floor plan' }));
    expect(await screen.findByText(/vision model is busy/)).toBeInTheDocument();
    expect(api.readDrawing).toHaveBeenCalledWith('h1', 'p1', true);
  });

  it('says when the drawing could not be read', async () => {
    const { api } = fakeApi({
      readDrawing: vi.fn(() => Promise.resolve(job({ status: 'failed', error: 'x' }))),
    });
    renderStart(api);
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await userEvent.upload(
      screen.getByLabelText('Choose the floor plan'),
      new File([new Uint8Array(4)], 'plan.png', { type: 'image/png' }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Read the floor plan' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('could not read the drawing');
  });

  it('builds rooms from words', async () => {
    const { api, saved } = fakeApi();
    const router = renderStart(api);
    await userEvent.click(screen.getByRole('radio', { name: /describe it in words/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await userEvent.type(
      screen.getByLabelText('Describe the rooms'),
      'kitchen 3x4{enter}bathroom 2x2',
    );
    expect(screen.getByText('2 rooms recognised.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Create the home' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/homes/h1');
    });
    expect(saved[0]?.floors[0]?.rooms.map((r) => r.type)).toEqual(['kitchen', 'bathroom']);
  });

  it('opens the editor straight away for photos or an empty plan', async () => {
    const { api } = fakeApi();
    const router = renderStart(api);
    await userEvent.click(screen.getByRole('radio', { name: /photos of the rooms/ }));
    expect(screen.getByText(/upload photos from/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Create the home' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/homes/h1');
    });
  });

  it('shows the freehand sheet and goes back', async () => {
    const { api } = fakeApi();
    renderStart(api);
    await userEvent.click(screen.getByRole('radio', { name: /draw it here/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByRole('img', { name: 'Drawing sheet' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "I'm done" })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByLabelText('Home name')).toBeInTheDocument();
  });
});
