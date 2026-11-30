import type { PhotoOut, ReconstructionOut } from '@hometwin/api-client';
import type { CatalogAsset } from '@hometwin/catalog';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { ApiError } from '../../lib/api';
import { EditorProvider } from './context';
import { PhotosPanel } from './PhotosPanel';
import { parseProposals, type ReconstructionApi, type RoomRequest } from './reconstruction';
import type { EditorStore } from './store';
import { makeStore } from './testing';

const photo = (id: string, issues: string[] = []): PhotoOut => ({
  id,
  width: 768,
  height: 1024,
  sizeBytes: 1000,
  focal35mm: 13,
  roomId: 'r',
  quality: { issues },
  url: `https://store.test/${id}.jpg`,
  createdAt: '2026-01-01T00:00:00Z',
});

const dim = (value: number, source = 'photos+text-scale', confidence = 0.7) => ({
  value,
  source,
  confidence,
});

function job(status: ReconstructionOut['status'], result: unknown = null): ReconstructionOut {
  return {
    id: 'j1',
    homeId: 'h1',
    status,
    stage: status === 'running' ? 'layout' : status === 'succeeded' ? 'done' : 'queued',
    progress: status === 'succeeded' ? 100 : 40,
    result: result as ReconstructionOut['result'],
    error: null,
    createdAt: 'x',
    updatedAt: 'x',
  };
}

class FakeApi implements ReconstructionApi {
  uploads: string[] = [];
  started: RoomRequest[][] = [];
  states: ReconstructionOut[] = [];
  failUpload = false;

  uploadPhoto(_home: string, file: File) {
    if (this.failUpload)
      return Promise.reject(
        new ApiError(422, { detail: 'Only JPEG, PNG and WebP photos are accepted' }),
      );
    this.uploads.push(file.name);
    return Promise.resolve(
      photo(`p${this.uploads.length}`, this.uploads.length === 2 ? ['too_dark'] : []),
    );
  }

  start(_home: string, rooms: RoomRequest[]) {
    this.started.push(rooms);
    return Promise.resolve(job('queued'));
  }

  get() {
    return Promise.resolve(
      this.states.length > 1
        ? (this.states.shift() as ReconstructionOut)
        : (this.states[0] as ReconstructionOut),
    );
  }
}

let store: EditorStore;
let api: FakeApi;

const asset = (id: string, category: string, x: number, y: number, z: number): CatalogAsset => ({
  id,
  name: id,
  category: category as CatalogAsset['category'],
  styles: ['modern'],
  placement: 'floor',
  dimensions: { x, y, z },
  license: 'CC0-1.0',
  authors: ['a'],
  sourceUrl: 'https://example.test',
  files: { lod0: `${id}.glb`, lod1: `${id}.glb` },
  bytes: { lod0: 1, lod1: 1 },
});
let catalog: Map<string, CatalogAsset> = new Map();

function renderPanel() {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <EditorProvider store={store} catalog={catalog}>
        <PhotosPanel homeId="h1" api={api} />
      </EditorProvider>
    </QueryClientProvider>,
  );
}

const file = (name: string) =>
  new File([new Uint8Array([0xff, 0xd8, 0xff])], name, { type: 'image/jpeg' });

beforeEach(() => {
  store = makeStore();
  api = new FakeApi();
  catalog = new Map();
});

describe('PhotosPanel', () => {
  it('uploads photos, shows quality issues, estimates, lets the user correct and adds the room', async () => {
    const result = {
      version: 1,
      rooms: [
        {
          ref: 'x',
          name: 'Soggiorno',
          type: 'living',
          width: dim(4.6),
          depth: dim(3.9),
          height: dim(2.7, 'text', 1),
          cameraHeight: 1.5,
          warnings: ['Check the photos'],
          photos: [
            { photoId: 'p1', ok: true },
            { photoId: 'p2', ok: false, error: 'The floor is not visible' },
          ],
        },
      ],
    };
    api.states = [job('running'), job('succeeded', result)];
    renderPanel();
    fireEvent.change(screen.getByLabelText('Room and known measurements'), {
      target: { value: 'soggiorno, altezza 2,70' },
    });
    expect(screen.getByRole('button', { name: 'Estimate room' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Photo 1'), { target: { files: [file('a.jpg')] } });
    fireEvent.change(screen.getByLabelText('Photo 2'), { target: { files: [file('b.jpg')] } });
    expect(await screen.findByText('too dark')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Estimate room' }));

    expect(api.started[0]?.[0]).toMatchObject({
      name: 'Soggiorno',
      type: 'living',
      height: 2.7,
      photoIds: ['p1', 'p2'],
      detectFurniture: true,
    });
    const card = await screen.findByRole(
      'region',
      { name: 'Proposal: Soggiorno' },
      { timeout: 4000 },
    );
    expect(card).toHaveTextContent('from your text');
    expect(card).toHaveTextContent('confidence 70%');
    expect(card).toHaveTextContent('Check the photos');
    expect(card).toHaveTextContent('The floor is not visible');

    const width = screen.getByLabelText('Width (m)');
    await userEvent.clear(width);
    await userEvent.type(width, '4,8{Enter}');
    await userEvent.click(screen.getByRole('button', { name: 'Add to plan' }));
    const room = store.getState().history.present.geometry.floors[0].rooms[0];
    expect(room?.name).toBe('Soggiorno');
    expect(room?.outline[1]?.x).toBe(4.8);
    expect(room?.ceiling).toEqual({
      planes: [{ a: 0, b: 0, c: 2.7 }],
      preset: { kind: 'flat', height: 2.7 },
    });
    expect(screen.getByText(/Added to the plan/)).toBeInTheDocument();
  }, 20_000); // many user events: ~5 s on a loaded machine

  it('lists detected furniture, lets the user choose models and adds the ticked pieces', async () => {
    catalog = new Map(
      [
        asset('sofa-small', 'sofa', 1.6, 0.8, 0.9),
        asset('sofa-large', 'sofa', 2.4, 0.8, 0.95),
        asset('chair-1', 'chair', 0.5, 0.9, 0.5),
      ].map((a) => [a.id, a]),
    );
    const piece = (category: string, x: number, z: number, confidence: number, width = 1.7) => ({
      category,
      position: [x, z],
      rotationY: 0,
      size: { width, depth: 0.9, height: 0.8 },
      confidence,
      photoId: 'p1',
      box: [0.1, 0.5, 0.4, 0.8],
    });
    const result = {
      rooms: [
        {
          ref: 'x',
          name: 'Living',
          type: 'living',
          width: dim(5),
          depth: dim(4),
          height: dim(2.7, 'text', 1),
          cameraHeight: 1.5,
          warnings: [],
          photos: [{ photoId: 'p1', ok: true }],
          furniture: [
            piece('sofa', 2.5, 0.5, 0.8),
            piece('chair', 4, 3, 0.4, 0.5),
            piece('bed', 1, 3, 0.9, 1.6),
          ],
        },
      ],
    };
    api.states = [job('succeeded', result)];
    renderPanel();
    fireEvent.change(screen.getByLabelText('Photo 1'), { target: { files: [file('a.jpg')] } });
    await screen.findByRole('img', { name: 'Photo 1' });
    await userEvent.click(screen.getByLabelText(/Also look for furniture/));
    await userEvent.click(screen.getByLabelText(/Also look for furniture/));
    await userEvent.click(screen.getByRole('button', { name: 'Estimate room' }));
    expect(api.started[0]?.[0]?.detectFurniture).toBe(true);

    const group = await screen.findByRole('group', { name: /3 pieces of furniture found/ });
    expect(group).toHaveTextContent('Sofas');
    expect(group).toHaveTextContent('no model in this category'); // bed: nothing in this catalogue
    const sofa = screen.getByRole('checkbox', { name: 'Sofas' });
    const chair = screen.getByRole('checkbox', { name: 'Chairs' });
    const bed = screen.getByRole('checkbox', { name: 'Beds' });
    expect(sofa).toBeChecked(); // 80 % ≥ preselect threshold
    expect(chair).not.toBeChecked(); // 40 %
    expect(bed).toBeDisabled(); // until the user picks a model
    const model = screen.getByRole('combobox', { name: 'Catalogue model for Sofas' });
    expect(model).toHaveValue('sofa-small'); // closest to the measured 1.7 m
    await userEvent.selectOptions(model, 'sofa-large');
    await userEvent.click(chair);
    // The "bed" is really a sofa: the user picks a model from another category.
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Catalogue model for Beds' }),
      'sofa-small',
    );
    expect(bed).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Add to plan' }));

    const s = store.getState().history.present;
    expect(s.variant.furniture.map((f) => f.assetId)).toEqual([
      'sofa-large',
      'chair-1',
      'sofa-small',
    ]);
    expect(s.variant.furniture[0]?.provenance).toEqual({
      source: 'ai',
      confidence: 0.8,
      reviewed: true,
    });
    expect(s.geometry.floors[0].rooms[0]?.provenance?.source).toBe('ai');
  });

  it('can skip furniture detection', async () => {
    renderPanel();
    fireEvent.change(screen.getByLabelText('Photo 1'), { target: { files: [file('a.jpg')] } });
    await screen.findByRole('img', { name: 'Photo 1' });
    await userEvent.click(screen.getByLabelText(/Also look for furniture/));
    api.states = [job('running')];
    await userEvent.click(screen.getByRole('button', { name: 'Estimate room' }));
    expect(api.started[0]?.[0]?.detectFurniture).toBe(false);
  });

  it('reports upload rejections and failed jobs', async () => {
    renderPanel();
    api.failUpload = true;
    fireEvent.change(screen.getByLabelText('Photo 1'), { target: { files: [file('x.gif')] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Only JPEG, PNG and WebP');
    api.failUpload = false;
    fireEvent.change(screen.getByLabelText('Photo 1'), { target: { files: [file('a.jpg')] } });
    await screen.findByRole('img', { name: 'Photo 1' });
    api.states = [job('failed')];
    await userEvent.click(screen.getByRole('button', { name: 'Estimate room' }));
    expect(await screen.findByText(/The estimate failed/)).toBeInTheDocument();
  });

  it('rejects malformed results instead of using them', async () => {
    renderPanel();
    fireEvent.change(screen.getByLabelText('Photo 1'), { target: { files: [file('a.jpg')] } });
    await screen.findByRole('img', { name: 'Photo 1' });
    api.states = [job('succeeded', { rooms: [{ width: { value: -1 } }] })];
    await userEvent.click(screen.getByRole('button', { name: 'Estimate room' }));
    await waitFor(() => {
      expect(screen.getByText('The result could not be read.')).toBeInTheDocument();
    });
  });
});

describe('parseProposals', () => {
  it('validates and normalises', () => {
    const [p] = parseProposals({
      rooms: [
        { ref: 'r', name: 'R', width: dim(3), depth: dim(4), height: dim(2.6, 'default', 7) },
      ],
    });
    expect(p?.type).toBe('other');
    expect(p?.height.confidence).toBe(1);
    expect(p?.photos).toEqual([]);
    expect(() => parseProposals(null)).toThrow();
    expect(() =>
      parseProposals({ rooms: [{ width: dim(3, 'magic'), depth: dim(4), height: dim(3) }] }),
    ).toThrow();
  });

  it('validates furniture', () => {
    const base = { ref: 'r', name: 'R', width: dim(3), depth: dim(4), height: dim(2.6) };
    const good = {
      category: 'sofa',
      position: [1, 2],
      rotationY: 0,
      size: { width: 2, depth: 0.9, height: 0.8 },
      confidence: 3,
      photoId: 'p',
    };
    const [p] = parseProposals({ rooms: [{ ...base, furniture: [good] }] });
    expect(p?.furniture[0]).toMatchObject({ category: 'sofa', position: [1, 2], confidence: 0 });
    for (const bad of [
      { ...good, category: '<script>' },
      { ...good, position: [1] },
      { ...good, position: [1, Number.NaN] },
      { ...good, rotationY: 99 },
      { ...good, size: { width: 0, depth: 1, height: 1 } },
      null,
    ]) {
      expect(() => parseProposals({ rooms: [{ ...base, furniture: [bad] }] })).toThrow();
    }
  });
});
