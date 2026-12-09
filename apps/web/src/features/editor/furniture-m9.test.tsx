import type { CatalogAsset } from '@hometwin/catalog';
import { addOpening, addRectRoom } from '@hometwin/editor-core';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import i18n from 'i18next';
import { openingParts } from '../viewer/modern3d';
import { CatalogPanel, mountHeight } from './CatalogPanel';
import { EditorProvider } from './context';
import { PlanView } from './PlanView';
import { openingChoice, PropertiesPanel } from './PropertiesPanel';
import type { EditorStore } from './store';
import { makeStore } from './testing';

let store: EditorStore;
const label = (i: { label?: string; assetId: string }) => i.label ?? i.assetId;

const asset = (o: Partial<CatalogAsset>): CatalogAsset => ({
  id: 'kitchen-wall-60-white',
  name: 'Wall unit 60, white',
  names: { it: 'Pensile 60, bianco' },
  category: 'kitchen',
  styles: ['minimal'],
  placement: 'wall',
  elevation: 1.45,
  group: 'kitchen-wall-60',
  dimensions: { x: 0.6, y: 0.72, z: 0.35 },
  license: 'CC0-1.0',
  authors: ['HomeTwin contributors'],
  sourceUrl: 'https://example.invalid',
  files: { lod0: 'a/lod0.glb', lod1: 'a/lod1.glb' },
  bytes: { lod0: 1, lod1: 1 },
  ...o,
});

function renderWith(ui: React.ReactNode) {
  return render(
    <EditorProvider store={store} catalog={new Map()}>
      {ui}
    </EditorProvider>,
  );
}

const floor = () => store.getState().history.present.geometry.floors[0];

beforeEach(() => {
  store = makeStore();
  store.getState().dispatch(
    addRectRoom({
      floorId: 'f0',
      name: 'Living',
      type: 'living',
      origin: { x: 0, z: 0 },
      width: 5,
      depth: 4,
      height: 2.7,
    }),
  );
});

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('mounting height (M9)', () => {
  it('uses the catalogue elevation, else 1.4 m for wall pieces and the floor otherwise', () => {
    expect(mountHeight({ placement: 'wall', elevation: 1.45 })).toBe(1.45);
    expect(mountHeight({ placement: 'wall', elevation: 0.12 })).toBe(0.12);
    expect(mountHeight({ placement: 'wall' })).toBe(1.4);
    expect(mountHeight({ placement: 'floor' })).toBe(0);
  });
});

describe('catalogue panel in Italian (M9)', () => {
  it('lists Italian names, finds them by search and adds wall units at their height', async () => {
    await i18n.changeLanguage('it');
    const fridge = asset({
      id: 'fridge-combi-white',
      name: 'Fridge freezer, white',
      names: { it: 'Frigorifero combinato, bianco' },
      category: 'appliance',
      placement: 'floor',
      elevation: undefined,
      group: 'fridge-60',
      dimensions: { x: 0.6, y: 1.85, z: 0.66 },
    });
    renderWith(<CatalogPanel assets={[asset({}), fridge]} />);
    expect(screen.getByText('Pensile 60, bianco')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Elettrodomestici' })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Cerca'), 'frigo');
    expect(screen.queryByText('Pensile 60, bianco')).not.toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Cerca'));
    await userEvent.click(screen.getByRole('button', { name: /Pensile 60, bianco/ }));
    const item = store.getState().history.present.variant.furniture[0];
    expect(item?.label).toBe('Pensile 60, bianco');
    expect(item?.position.y).toBe(1.45);
  });
});

describe('French window (M9)', () => {
  const wallId = () => floor().walls[0]?.id ?? '';

  it('is added from the wall panel: 1.2 × 2.2 m, sill 0', async () => {
    renderWith(<PropertiesPanel labelFor={label} />);
    await userEvent.click(screen.getByRole('button', { name: /^Wall 1/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Add French window' }));
    expect(floor().openings[0]).toMatchObject({
      kind: 'window',
      width: 1.2,
      height: 2.2,
      sillHeight: 0,
    });
    expect(screen.getByLabelText('Type')).toHaveValue('frenchWindow');
  });

  it('switching kinds moves the sill and the height', async () => {
    store.getState().dispatch(
      addOpening({
        wallId: wallId(),
        kind: 'window',
        offset: 1,
        width: 1.2,
        height: 1.2,
        sillHeight: 0.9,
      }),
    );
    renderWith(<PropertiesPanel labelFor={label} />);
    await userEvent.click(screen.getByRole('button', { name: 'Window 1.20 m' }));
    await userEvent.selectOptions(screen.getByLabelText('Type'), 'frenchWindow');
    expect(floor().openings[0]).toMatchObject({ kind: 'window', sillHeight: 0, height: 2.2 });
    await userEvent.selectOptions(screen.getByLabelText('Type'), 'window');
    expect(floor().openings[0]).toMatchObject({ kind: 'window', sillHeight: 0.9, height: 1.2 });
    await userEvent.selectOptions(screen.getByLabelText('Type'), 'door');
    expect(floor().openings[0]?.kind).toBe('door');
  });

  it('fits under a low wall and leaves other kinds alone', () => {
    const win = { kind: 'window' as const, sillHeight: 0.9, height: 1.2 };
    expect(openingChoice('frenchWindow', win, 2.1)).toEqual({
      kind: 'window',
      sillHeight: 0,
      height: 2.05,
    });
    expect(openingChoice('window', win, 2.7)).toEqual({ kind: 'window' });
    expect(openingChoice('passage', win, 2.7)).toEqual({ kind: 'passage' });
  });

  it('3D: a threshold instead of a sill, and a rail across the leaves', () => {
    const wall = {
      id: 'w',
      start: { x: 0, z: 0 },
      end: { x: 4, z: 0 },
      height: 2.7,
      thickness: 0.2,
    };
    const french = {
      id: 'o',
      wallId: 'w',
      kind: 'window' as const,
      offset: 1,
      width: 1.2,
      height: 2.2,
      sillHeight: 0,
    };
    const p = openingParts(wall, french);
    expect(p.sill.map((b) => b.key)).toEqual(['o-threshold']);
    expect(p.sill[0]?.position[1]).toBeGreaterThanOrEqual(0);
    expect(p.frame.map((b) => b.key)).toContain('o-rail');
    expect(p.glass).toHaveLength(1);
  });

  it('plan: drawn with the glass line and two leaves', () => {
    store.getState().dispatch(
      addOpening({
        wallId: wallId(),
        kind: 'window',
        offset: 1,
        width: 1.2,
        height: 2.2,
        sillHeight: 0,
      }),
    );
    renderWith(<PlanView labelFor={label} />);
    const mark = screen.getByTestId('french-window');
    expect(mark.querySelectorAll('path')).toHaveLength(2);
    expect(mark.querySelector('.plan-window')).not.toBeNull();
  });
});
