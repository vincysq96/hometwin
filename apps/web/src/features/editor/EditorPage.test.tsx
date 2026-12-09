import type { Catalog } from '@hometwin/catalog';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditorPage } from './EditorPage';
import { FakeSceneApi } from './testing';

vi.mock('./Scene3D', () => ({
  default: () => <div role="img" aria-label="3D view of the home" />,
}));

const catalog: Catalog = {
  version: 1,
  generatedAt: 'now',
  materials: [],
  styles: [],
  assets: [
    {
      id: 'sofa-modern-2',
      name: 'Leather sofa',
      category: 'sofa',
      styles: ['modern'],
      placement: 'floor',
      dimensions: { x: 1.8, y: 0.7, z: 0.8 },
      license: 'CC0-1.0',
      authors: ['K'],
      sourceUrl: 'https://polyhaven.com/a/sofa_02',
      files: { lod0: 'sofa-modern-2/lod0.glb', lod1: 'sofa-modern-2/lod1.glb' },
      bytes: { lod0: 1, lod1: 1 },
    },
    {
      id: 'chair-dining',
      name: 'Dining chair',
      category: 'chair',
      styles: ['scandinavian'],
      placement: 'floor',
      dimensions: { x: 0.43, y: 0.97, z: 0.58 },
      license: 'CC0-1.0',
      authors: ['K'],
      sourceUrl: 'https://polyhaven.com/a/dining_chair_02',
      files: { lod0: 'chair-dining/lod0.glb', lod1: 'chair-dining/lod1.glb' },
      bytes: { lod0: 1, lod1: 1 },
    },
  ],
};

let api: FakeSceneApi;
let router: ReturnType<typeof createMemoryRouter>;

function renderEditor() {
  router = createMemoryRouter(
    [
      { path: '/homes/:homeId', element: <EditorPage api={api} /> },
      { path: '/', element: <p>home list</p> },
    ],
    {
      initialEntries: ['/homes/h1'],
    },
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const svgRect = {
  left: 0,
  top: 0,
  width: 600,
  height: 400,
  right: 600,
  bottom: 400,
  x: 0,
  y: 0,
  toJSON: () => ({}),
};

beforeEach(() => {
  api = new FakeSceneApi();
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify(catalog), { headers: { 'Content-Type': 'application/json' } }),
      ),
    ),
  );
  vi.spyOn(SVGSVGElement.prototype, 'getBoundingClientRect').mockReturnValue(svgRect);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function addRoomsFromText(text: string) {
  const area = await screen.findByLabelText('Describe your rooms');
  fireEvent.change(area, { target: { value: text } });
  await userEvent.click(screen.getByRole('button', { name: /^Add \d+ rooms?$/ }));
}

const plan = () => screen.getByRole('img', { name: 'Floor plan' });

describe('editor', () => {
  it('builds rooms from text, undoes and redoes', async () => {
    renderEditor();
    await addRoomsFromText(
      'soggiorno 5x4 m, finestra a nord larga 1,2 m\ncucina 3x4, porta a ovest\ncamera 4x3,5',
    );
    expect(within(plan()).getByText('Soggiorno')).toBeInTheDocument();
    expect(within(plan()).getByText('Cucina')).toBeInTheDocument();
    expect(within(plan()).getByText('20.0 m²')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(within(plan()).queryByText('Soggiorno')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Redo' }));
    expect(within(plan()).getByText('Soggiorno')).toBeInTheDocument();
  });

  it('previews parse results and warnings before adding', async () => {
    renderEditor();
    const area = await screen.findByLabelText('Describe your rooms');
    fireEvent.change(area, { target: { value: 'cucina grande' } });
    expect(screen.getByText(/dimensions missing/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Add 0 rooms/ })).toBeDisabled();
  });

  it('adds furniture from the catalogue, edits it in the properties panel and deletes it', async () => {
    renderEditor();
    await addRoomsFromText('soggiorno 5x4');
    await userEvent.type(screen.getByLabelText('Search'), 'sofa');
    expect(screen.queryByText('Dining chair')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add Leather sofa' }));
    expect(screen.getByRole('heading', { name: /Furniture: Leather sofa/ })).toBeInTheDocument();
    const x = screen.getByLabelText('X (m)');
    await userEvent.clear(x);
    await userEvent.type(x, '1,5{Enter}');
    await waitFor(() => {
      expect(screen.getByLabelText('X (m)')).toHaveValue('1.5');
    });
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(screen.getByText('Select something in the plan or the 3D view.')).toBeInTheDocument();
  });

  it('keyboard: arrows nudge, R rotates, Ctrl+D duplicates, Ctrl+Z undoes', async () => {
    renderEditor();
    await addRoomsFromText('soggiorno 5x4');
    await userEvent.click(screen.getByRole('button', { name: 'Add Dining chair' }));
    const xBefore = Number(screen.getByLabelText<HTMLInputElement>('X (m)').value);
    act(() => {
      (document.activeElement as HTMLElement | null)?.blur();
    });
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(Number(screen.getByLabelText<HTMLInputElement>('X (m)').value)).toBeCloseTo(
      xBefore + 0.05,
    );
    fireEvent.keyDown(window, { key: 'r' });
    expect(screen.getByLabelText('Rotation (°)')).toHaveValue('15');
    fireEvent.keyDown(window, { key: 'd', ctrlKey: true });
    expect(screen.getAllByRole('button', { name: 'Dining chair' })).toHaveLength(2);
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(screen.getAllByRole('button', { name: 'Dining chair' })).toHaveLength(1);
  });

  it('drags furniture in the plan as a single undo step', async () => {
    renderEditor();
    await addRoomsFromText('soggiorno 5x4');
    await userEvent.click(screen.getByRole('button', { name: 'Add Dining chair' }));
    const shape = document.querySelector('[data-testid^="furniture-"]');
    if (!shape) throw new Error('no furniture shape');
    const svg = plan();
    fireEvent.pointerDown(shape, { clientX: 300, clientY: 200, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 320, clientY: 200, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 340, clientY: 210, pointerId: 1 });
    fireEvent.pointerUp(svg, { pointerId: 1 });
    const moved = Number(screen.getByLabelText<HTMLInputElement>('X (m)').value);
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    const back = Number(screen.getByLabelText<HTMLInputElement>('X (m)').value);
    expect(moved).not.toBe(back);
  });

  it('draws a wall with the wall tool and adds a door from the properties panel', async () => {
    renderEditor();
    await screen.findByRole('toolbar');
    await userEvent.click(screen.getByRole('radio', { name: 'Draw wall' }));
    const svg = plan();
    fireEvent.pointerDown(svg, { clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 400, clientY: 100, pointerId: 1 });
    fireEvent.pointerDown(svg, { clientX: 400, clientY: 100, pointerId: 1 });
    await userEvent.click(screen.getByRole('radio', { name: 'Select' }));
    await userEvent.click(screen.getByRole('button', { name: /^Wall 1/ }));
    expect(screen.getByRole('heading', { name: 'Wall' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add door' }));
    expect(screen.getByRole('heading', { name: 'Opening' })).toBeInTheDocument();
    expect(screen.getByLabelText('Type')).toHaveValue('door');
  });

  it('renames a room and changes its type', async () => {
    renderEditor();
    await addRoomsFromText('studio 3x3');
    await userEvent.click(screen.getByRole('button', { name: 'Studio' }));
    const name = screen.getByLabelText('Name');
    await userEvent.clear(name);
    await userEvent.type(name, 'Home office{Enter}');
    await userEvent.selectOptions(screen.getByLabelText('Room type'), 'bedroom');
    expect(within(plan()).getByText('Home office')).toBeInTheDocument();
  });

  it('saves on demand and handles a conflict by overwriting', async () => {
    renderEditor();
    await addRoomsFromText('bagno 2x2');
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save now' }));
    await screen.findByText('All changes saved');
    expect(api.geometry.version).toBe(2);

    api.geometry.version = 7; // another tab saved meanwhile
    await addRoomsFromText('ripostiglio 1x1');
    await userEvent.click(screen.getByRole('button', { name: 'Save now' }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('changed elsewhere');
    await userEvent.click(screen.getByRole('button', { name: 'Keep mine and overwrite' }));
    await screen.findByText('All changes saved');
    expect(api.geometry.version).toBe(8);
  });

  it('duplicates the variant and switches to it', async () => {
    renderEditor();
    await screen.findByRole('toolbar');
    await userEvent.click(screen.getByRole('button', { name: 'Duplicate variant' }));
    await waitFor(() => {
      expect(router.state.location.search).toBe('?variant=v2');
    });
    expect(api.variants.get('v2')?.name).toBe('Original copy');
  });

  it('zooms with the wheel, pans by dragging empty space, and deselects', async () => {
    renderEditor();
    await addRoomsFromText('soggiorno 5x4');
    const svg = plan();
    const before = svg.getAttribute('viewBox');
    fireEvent.wheel(svg, { deltaY: -100, clientX: 300, clientY: 200 });
    const zoomed = svg.getAttribute('viewBox');
    expect(zoomed).not.toBe(before);
    fireEvent.pointerDown(svg, { clientX: 10, clientY: 10, pointerId: 2 });
    fireEvent.pointerMove(svg, { clientX: 60, clientY: 40, pointerId: 2 });
    fireEvent.pointerUp(svg, { pointerId: 2 });
    expect(svg.getAttribute('viewBox')).not.toBe(zoomed);
    fireEvent.wheel(svg, { deltaY: 100, clientX: 300, clientY: 200 });
    expect(screen.getByText('Select something in the plan or the 3D view.')).toBeInTheDocument();
  });

  it('filters the catalogue by category and style, and places items in the selected room', async () => {
    renderEditor();
    await addRoomsFromText('soggiorno 5x4\ncamera 3x3');
    await userEvent.selectOptions(screen.getByLabelText('Category'), 'chair');
    expect(screen.queryByText('Leather sofa')).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Style'), 'modern');
    expect(screen.getByText('No furniture matches.')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Style'), '');
    // Room shapes are the clickable part (names are drawn on top and let clicks through).
    fireEvent.pointerDown(within(plan()).getAllByTestId(/^room-/)[1] as Element, { pointerId: 1 });
    await userEvent.click(screen.getByRole('button', { name: 'Add Dining chair' }));
    const x = Number(screen.getByLabelText<HTMLInputElement>('X (m)').value);
    expect(x).toBeGreaterThan(6); // inside the second room (x from 6 to 9)
  });

  it('works without the catalogue (network failure) and says so', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('', { status: 503 }))),
    );
    renderEditor();
    expect(await screen.findByText('Could not load the catalogue.')).toBeInTheDocument();
    expect(screen.getByRole('toolbar')).toBeInTheDocument();
  });

  it('shows an error when the home cannot be loaded', async () => {
    api.geometry.doc = { broken: true };
    renderEditor();
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load this home.');
  });
});

describe('locales', () => {
  it('Italian and English have exactly the same keys', () => {
    const load = (l: string) =>
      ['locales', 'structures', 'design', 'tour']
        .map(
          (dir) =>
            JSON.parse(
              readFileSync(join(__dirname, '../../i18n', dir, `${l}.json`), 'utf8'),
            ) as Record<string, unknown>,
        )
        .reduce((all, part) => ({ ...all, ...part }), {});
    const keys = (o: Record<string, unknown>, p = ''): string[] =>
      Object.entries(o).flatMap(([k, v]) =>
        typeof v === 'object' && v !== null
          ? keys(v as Record<string, unknown>, `${p}${k}.`)
          : [`${p}${k}`],
      );
    expect(keys(load('it')).sort()).toEqual(keys(load('en')).sort());
  });
});
