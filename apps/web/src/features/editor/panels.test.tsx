import { addFurniture, addOpening, addRectRoom, flatCeiling } from '@hometwin/editor-core';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { EditorProvider } from './context';
import { NumberField, parseNumber } from './fields';
import { PropertiesPanel } from './PropertiesPanel';
import { RoomsPanel } from './RoomsPanel';
import type { EditorStore } from './store';
import { makeStore } from './testing';
import { Toolbar } from './Toolbar';

let store: EditorStore;
const label = (i: { label?: string; assetId: string }) => i.label ?? i.assetId;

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
      name: 'Living',
      type: 'living',
      origin: { x: 0, z: 0 },
      width: 5,
      depth: 4,
      height: 2.7,
    }),
  );
});

const floor = () => store.getState().history.present.geometry.floors[0];

describe('PropertiesPanel', () => {
  it('edits wall coordinates and size', async () => {
    renderWith(<PropertiesPanel labelFor={label} />);
    await userEvent.click(screen.getByRole('button', { name: /^Wall 1/ }));
    const thickness = screen.getByLabelText('Thickness (m)');
    await userEvent.clear(thickness);
    await userEvent.type(thickness, '0,2{Enter}');
    expect(floor().walls[0]?.thickness).toBe(0.2);
    const startX = screen.getByLabelText('Start X (m)');
    await userEvent.clear(startX);
    await userEvent.type(startX, '-1{Enter}');
    expect(floor().walls[0]?.start.x).toBe(-1);
    await userEvent.click(screen.getByRole('button', { name: 'Add window' }));
    expect(floor().openings[0]?.kind).toBe('window');
  });

  it('edits an opening, including an invalid value that is rejected by validation', async () => {
    store.getState().dispatch(
      addOpening({
        wallId: floor().walls[0]?.id ?? '',
        kind: 'door',
        offset: 1,
        width: 0.8,
        height: 2.1,
        sillHeight: 0,
      }),
    );
    renderWith(<PropertiesPanel labelFor={label} />);
    await userEvent.click(screen.getByRole('button', { name: 'Door 0.80 m' }));
    await userEvent.selectOptions(screen.getByLabelText('Type'), 'passage');
    expect(floor().openings[0]?.kind).toBe('passage');
    const offset = screen.getByLabelText('Offset from start (m)');
    await userEvent.clear(offset);
    await userEvent.type(offset, '4.9{Enter}'); // would exceed the 5 m wall
    expect(floor().openings[0]?.offset).toBe(1);
    expect(store.getState().message).toMatch(/extends beyond/);
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(floor().openings).toEqual([]);
  });

  it('locks furniture and snaps it to the nearest wall', async () => {
    store.getState().dispatch(
      addFurniture({
        assetId: 'sofa',
        floorId: 'f0',
        label: 'Sofa',
        position: { x: 2.5, y: 0, z: 0.9 },
        dimensions: { x: 2, y: 0.8, z: 0.9 },
      }),
    );
    renderWith(<PropertiesPanel labelFor={label} />);
    await userEvent.click(screen.getByRole('button', { name: 'Sofa' }));
    await userEvent.click(screen.getByRole('button', { name: 'Snap to nearest wall' }));
    const item = () => store.getState().history.present.variant.furniture[0];
    expect(item()?.position.z).toBeCloseTo(0.05 + 0.45);
    await userEvent.click(screen.getByLabelText('Locked'));
    expect(item()?.locked).toBe(true);
    expect(screen.getByLabelText('X (m)')).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
    expect(store.getState().history.present.variant.furniture).toHaveLength(2);
  });

  it('room ceiling and delete', async () => {
    renderWith(<PropertiesPanel labelFor={label} />);
    await userEvent.click(screen.getByRole('button', { name: 'Living' }));
    expect(screen.getByText('Area: 20.00 m²')).toBeInTheDocument();
    const ceiling = screen.getByLabelText('Ceiling height (m)');
    await userEvent.clear(ceiling);
    await userEvent.type(ceiling, '3{Enter}');
    expect(floor().rooms[0]?.ceiling).toEqual(flatCeiling(3));
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(floor().rooms).toEqual([]);
  });
});

describe('RoomsPanel', () => {
  it('adds a parametric rectangular room next to existing ones', async () => {
    renderWith(<RoomsPanel />);
    await userEvent.click(screen.getByText('Rectangular room'));
    const width = screen.getByLabelText('Width (m)');
    await userEvent.clear(width);
    await userEvent.type(width, '6{Enter}');
    await userEvent.click(screen.getByRole('button', { name: 'Add room' }));
    const rooms = floor().rooms;
    expect(rooms).toHaveLength(2);
    expect(rooms[1]?.outline[0]).toEqual({ x: 6, z: 0 });
    expect(rooms[1]?.outline[1]).toEqual({ x: 12, z: 0 });
  });
});

describe('Toolbar', () => {
  it('changes view, camera, grid and snapping', async () => {
    renderWith(
      <Toolbar
        variants={[{ id: 'v1', name: 'Original' }]}
        onSwitchVariant={() => undefined}
        onDuplicateVariant={() => undefined}
        onSaveNow={() => undefined}
      />,
    );
    const bar = screen.getByRole('toolbar');
    await userEvent.selectOptions(within(bar).getByLabelText('View'), 'plan');
    await userEvent.selectOptions(within(bar).getByLabelText('Camera'), 'walk');
    await userEvent.selectOptions(within(bar).getByLabelText('Grid'), '0.1');
    await userEvent.click(within(bar).getByLabelText('Snap to walls'));
    const s = store.getState();
    expect([s.view, s.camera, s.gridStep, s.snapToWalls]).toEqual(['plan', 'walk', 0.1, false]);
  });
});

describe('fields', () => {
  it('parses decimal commas and rejects junk', () => {
    expect(parseNumber('2,5')).toBe(2.5);
    expect(parseNumber(' ')).toBeUndefined();
    expect(parseNumber('abc')).toBeUndefined();
  });

  it('NumberField reverts out-of-range input and Escape cancels', () => {
    const commits: number[] = [];
    render(<NumberField label="H" value={2} min={1} max={3} onCommit={(v) => commits.push(v)} />);
    const input = screen.getByLabelText('H');
    fireEvent.change(input, { target: { value: '9' } });
    fireEvent.blur(input);
    expect(input).toHaveValue('2');
    fireEvent.change(input, { target: { value: '2.5' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(input).toHaveValue('2');
    fireEvent.change(input, { target: { value: '2.5' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(commits).toEqual([2.5]);
  });
});
