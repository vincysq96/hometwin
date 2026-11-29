import type { CatalogAsset, CatalogMaterial, Style } from '@hometwin/catalog';
import { addFurniture, addRectRoom, batch } from '@hometwin/editor-core';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { surfaceCatalog } from '../viewer/surfaces';
import { EditorProvider } from './context';
import { StylesPanel } from './StylesPanel';
import { makeStore } from './testing';

const lighting = {
  sky: '#ffffff',
  ground: '#000000',
  ambient: 1,
  sun: '#ffffff',
  sunIntensity: 1,
  background: '#ffffff',
};
const styles: Style[] = [
  {
    id: 'scandinavian',
    furniture: ['scandinavian'],
    floor: { default: 'oak', wet: 'tiles' },
    walls: 'white',
    lighting,
  },
  {
    id: 'industrial',
    furniture: ['industrial'],
    floor: { default: 'concrete', wet: 'concrete' },
    walls: 'brick',
    lighting,
  },
];
const mat = (id: string, kind: 'floor' | 'wall'): CatalogMaterial => ({
  id,
  name: id,
  kind,
  color: '#808080',
  license: 'CC0-1.0',
  authors: [],
});
const materials = [
  mat('oak', 'floor'),
  mat('tiles', 'floor'),
  mat('concrete', 'floor'),
  mat('white', 'wall'),
  mat('brick', 'wall'),
];
const asset = (id: string, tag: string): CatalogAsset =>
  ({
    id,
    name: id,
    category: 'sofa',
    styles: [tag],
    placement: 'floor',
    dimensions: { x: 1.8, y: 0.8, z: 0.8 },
  }) as CatalogAsset;
const assets = [asset('sofa-classic', 'classic'), asset('sofa-scandi', 'scandinavian')];

function setup() {
  const store = makeStore();
  const s = store.getState();
  s.dispatch(
    batch('setup', [
      addRectRoom({
        floorId: s.floorId,
        name: 'Living',
        type: 'living',
        origin: { x: 0, z: 0 },
        width: 4,
        depth: 3,
        height: 2.7,
      }),
      addFurniture({
        assetId: 'sofa-classic',
        floorId: s.floorId,
        position: { x: 1, y: 0, z: 1 },
        dimensions: { x: 1.8, y: 0.8, z: 0.8 },
      }),
    ]),
  );
  render(
    <EditorProvider
      store={store}
      catalog={new Map()}
      surfaces={surfaceCatalog({ materials, styles })}
    >
      <StylesPanel assets={assets} />
    </EditorProvider>,
  );
  return store;
}

describe('StylesPanel', () => {
  it('previews and applies a style as one undoable step', async () => {
    const store = setup();
    expect(screen.getByText('No style applied yet.')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Will change 1 floors, 4 walls and 1 pieces of furniture.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Apply Scandinavian' }));
    const v = store.getState().history.present.variant;
    expect(v.styleId).toBe('scandinavian');
    expect(v.furniture[0]?.assetId).toBe('sofa-scandi');
    expect(v.materials.filter((m) => m.materialId === 'white')).toHaveLength(4);
    expect(screen.getByText('Current style: Scandinavian')).toBeInTheDocument();
    store.getState().undo();
    expect(store.getState().history.present.variant.styleId).toBeUndefined();
  });

  it('lets the user pick another style and keep the furniture', async () => {
    const store = setup();
    await userEvent.selectOptions(screen.getByLabelText('Style'), 'industrial');
    await userEvent.click(screen.getByLabelText(/Also swap furniture/));
    expect(screen.getByRole('status')).toHaveTextContent('and 0 pieces');
    await userEvent.click(screen.getByRole('button', { name: 'Apply Industrial' }));
    const v = store.getState().history.present.variant;
    expect(v.styleId).toBe('industrial');
    expect(v.furniture[0]?.assetId).toBe('sofa-classic');
  });

  it('renders nothing without styles in the catalogue', () => {
    const { container } = render(
      <EditorProvider store={makeStore()} catalog={new Map()}>
        <StylesPanel assets={[]} />
      </EditorProvider>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
