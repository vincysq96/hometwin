import type { VariantSummary } from '@hometwin/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SceneApi } from '../editor/persistence';
import { blankScene } from '../editor/testing';
import { ComparePage, loadComparison } from './ComparePage';
import type { ExportMetadata } from './export';
import type { ViewerExports } from './StyledViewer';

const exported: { kind: string; meta?: ExportMetadata }[] = [];
const createUrl = vi.fn<(b: Blob) => string>();

vi.mock('./StyledViewer', () => ({
  default: function FakeViewer({
    label,
    onReady,
  }: {
    label: string;
    onReady?: (api: ViewerExports) => void;
  }) {
    useEffect(() => {
      onReady?.({
        png: () => {
          exported.push({ kind: 'png' });
          return Promise.resolve(new Blob(['png']));
        },
        glb: (meta) => {
          exported.push({ kind: 'glb', meta });
          return Promise.resolve(new Blob(['glb']));
        },
      });
    }, [onReady]);
    return <div role="img" aria-label={label} />;
  },
}));

const scene = blankScene();
const variants: VariantSummary[] = [
  { id: 'v1', name: 'Original' },
  { id: 'v2', name: 'Japandi copy' },
] as VariantSummary[];

function api(overrides: Partial<SceneApi> = {}): SceneApi {
  return {
    loadGeometry: () => Promise.resolve({ geometry: scene.geometry, version: 1 }),
    listVariants: () => Promise.resolve(variants),
    loadVariant: (id) =>
      Promise.resolve({
        layout: { ...scene.variant, ...(id === 'v2' ? { styleId: 'japandi' } : {}) },
        version: 1,
        homeId: 'h1',
        name: variants.find((v) => v.id === id)?.name ?? id,
      }),
    saveGeometry: () => Promise.reject(new Error('read only')),
    saveLayout: () => Promise.reject(new Error('read only')),
    createVariant: () => Promise.reject(new Error('read only')),
    ...overrides,
  };
}

function renderAt(path: string, sceneApi = api()) {
  const router = createMemoryRouter(
    [{ path: '/homes/:homeId/compare', element: <ComparePage api={sceneApi} /> }],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

beforeEach(() => {
  exported.length = 0;
  vi.stubGlobal('fetch', () => Promise.resolve(new Response('{}', { status: 404 })));
  createUrl.mockReset().mockReturnValue('blob:x');
  URL.createObjectURL = createUrl;
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('loadComparison', () => {
  it('defaults to the first two variants and ignores unknown ids', async () => {
    const r = await loadComparison(api(), 'h1', [undefined, 'nope']);
    expect([r.a, r.b]).toEqual(['v1', 'v2']);
    expect(r.data.layouts['v2']?.layout.styleId).toBe('japandi');
  });

  it('rejects invalid server documents and homes without variants', async () => {
    await expect(
      loadComparison(
        api({ loadGeometry: () => Promise.resolve({ geometry: {}, version: 1 }) }),
        'h1',
        [undefined, undefined],
      ),
    ).rejects.toThrow(/geometry/);
    await expect(
      loadComparison(api({ listVariants: () => Promise.resolve([]) }), 'h1', [
        undefined,
        undefined,
      ]),
    ).rejects.toThrow(/no variant/);
  });
});

describe('ComparePage', () => {
  it('shows two variants side by side, switches them and exports PNG and GLB', async () => {
    const router = renderAt('/homes/h1/compare?a=v1');
    expect(await screen.findByRole('img', { name: '3D view of Original' })).toBeInTheDocument();
    expect(await screen.findByRole('img', { name: '3D view of Japandi copy' })).toBeInTheDocument();
    expect(screen.getByText('Current style: Japandi')).toBeInTheDocument();
    expect(screen.getByText('Current style: no style')).toBeInTheDocument();
    expect(screen.getByLabelText('Cameras move together')).toBeChecked();

    const right = screen.getByRole('region', { name: 'Right variant' });
    await userEvent.click(right.querySelector('button') as HTMLButtonElement); // Screenshot
    await userEvent.click(
      screen.getAllByRole('button', { name: 'Export 3D (GLB)' })[1] as HTMLElement,
    );
    await waitFor(() => {
      expect(exported.map((e) => e.kind)).toEqual(['png', 'glb']);
    });
    expect(exported[1]?.meta).toMatchObject({ variant: 'Japandi copy', style: 'japandi' });
    expect(createUrl).toHaveBeenCalledTimes(2);

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Left variant' }), 'v2');
    expect(router.state.location.search).toBe('?a=v2&b=v2');
    await userEvent.click(screen.getByLabelText('Cameras move together'));
    expect(screen.getByLabelText('Cameras move together')).not.toBeChecked();
  });

  it('reports load errors', async () => {
    renderAt('/homes/h1/compare', api({ listVariants: () => Promise.reject(new Error('down')) }));
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be loaded');
  });

  it('reports export errors', async () => {
    renderAt('/homes/h1/compare');
    await screen.findByRole('img', { name: '3D view of Original' });
    createUrl.mockImplementation(() => {
      throw new Error('blocked');
    });
    await userEvent.click(
      screen.getAllByRole('button', { name: 'Screenshot (PNG)' })[0] as HTMLElement,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Export failed.');
  });
});
