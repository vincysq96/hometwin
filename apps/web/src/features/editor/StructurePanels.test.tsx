import { addRectRoom } from '@hometwin/editor-core';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { EditorProvider } from './context';
import { PlanView } from './PlanView';
import { PropertiesPanel } from './PropertiesPanel';
import type { EditorStore } from './store';
import { FloorsPanel } from './StructurePanels';
import { makeStore } from './testing';

let store: EditorStore;
const label = (i: { label?: string; assetId: string }) => i.label ?? i.assetId;

function renderWith(ui: React.ReactNode) {
  return render(
    <EditorProvider store={store} catalog={new Map()}>
      {ui}
    </EditorProvider>,
  );
}

const geometry = () => store.getState().history.present.geometry;
const room = () => geometry().floors[0].rooms[0];

beforeEach(() => {
  store = makeStore();
  store.getState().dispatch(
    addRectRoom({
      floorId: 'f0',
      name: 'Attic',
      type: 'bedroom',
      origin: { x: 0, z: 0 },
      width: 6,
      depth: 6,
      height: 2.7,
    }),
  );
  store.getState().select({ kind: 'room', id: room()?.id ?? '' });
});

describe('ceiling, beams and skylights', () => {
  it('turns a flat ceiling into a gable and shows the attic figures', async () => {
    renderWith(<PropertiesPanel labelFor={label} />);
    await userEvent.selectOptions(screen.getByLabelText('Ceiling shape'), 'gable');
    expect(room()?.ceiling.preset.kind).toBe('gable');
    const eave = screen.getByLabelText('Knee wall height (m)');
    await userEvent.clear(eave);
    await userEvent.type(eave, '1{Enter}');
    const ridge = screen.getByLabelText('Ridge height (m)');
    await userEvent.clear(ridge);
    await userEvent.type(ridge, '3,4{Enter}');
    const p = room()?.ceiling.preset;
    expect(p).toMatchObject({ kind: 'gable', eaveHeight: 1, ridgeHeight: 3.4 });
    // 6×6 gable 1.0 → 3.4: average 2.2 m, volume 79.2 m³, 1.5 m reached 0.625 m from each eave.
    const figures = within(screen.getByRole('region', { name: 'Ceiling' }));
    expect(figures.getByText(/2[.,]20 m$/)).toBeTruthy();
    expect(figures.getByText(/79[.,]20 m³/)).toBeTruthy();
    expect(figures.getByText(/28[.,]50 m²/)).toBeTruthy();
  });

  it('adds rafters with a ridge beam, replaces and removes them in single undo steps', async () => {
    renderWith(<PropertiesPanel labelFor={label} />);
    await userEvent.selectOptions(screen.getByLabelText('Ceiling shape'), 'gable');
    await userEvent.click(screen.getByRole('button', { name: 'Add beams' }));
    const n = room()?.beams?.length ?? 0;
    expect(n).toBeGreaterThan(4);
    expect(screen.getByText(`${n} beams`)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Remove beams' }));
    expect(room()?.beams ?? []).toEqual([]);
    store.getState().undo();
    expect(room()?.beams).toHaveLength(n);
  });

  it('adds a skylight on one slope, edits and deletes it', async () => {
    renderWith(<PropertiesPanel labelFor={label} />);
    await userEvent.selectOptions(screen.getByLabelText('Ceiling shape'), 'gable');
    await userEvent.click(screen.getByRole('button', { name: 'Add skylight' }));
    const sky = room()?.skylights?.[0];
    expect(sky).toMatchObject({ width: 0.78, length: 1.18 });
    expect(store.getState().selection).toEqual({ kind: 'skylight', id: sky?.id });
    expect(screen.queryByText(/crosses the ridge/)).toBeNull();
    const width = screen.getByLabelText('Width (m)');
    await userEvent.clear(width);
    await userEvent.type(width, '0,66{Enter}');
    expect(room()?.skylights?.[0]?.width).toBe(0.66);
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(room()?.skylights ?? []).toEqual([]);
  });
});

describe('floors and stairs', () => {
  it('adds a floor on top, a stair up to it, and deletes the floor after confirming', async () => {
    renderWith(
      <>
        <FloorsPanel />
        <PropertiesPanel labelFor={label} />
      </>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Add floor' }));
    expect(geometry().floors).toHaveLength(2);
    const upper = geometry().floors[1];
    expect(upper?.elevation).toBeCloseTo(2.95); // 2.70 ceiling + 0.25 slab
    expect(store.getState().floorId).toBe(upper?.id);

    await userEvent.click(screen.getByRole('radio', { name: 'Ground floor' }));
    await userEvent.click(
      screen.getByRole('button', { name: `Add stair to ${upper?.name ?? ''}` }),
    );
    const stair = geometry().floors[0].stairs?.[0];
    expect(stair?.toFloorId).toBe(upper?.id);
    expect(geometry().floors[1]?.voids).toHaveLength(1);
    expect(screen.getByText(/2 risers \+ tread = [\d.,]+ cm/)).toBeTruthy();
    expect(screen.queryByText(/hard to climb|unsafe|Uncomfortable/)).toBeNull();

    const steps = screen.getByLabelText('Number of risers');
    await userEvent.clear(steps);
    await userEvent.type(steps, '10{Enter}');
    expect(screen.getByText('Risers higher than 20 cm are hard to climb.')).toBeTruthy();

    await userEvent.click(screen.getByRole('radio', { name: upper?.name ?? '' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete floor' }));
    await userEvent.click(screen.getByRole('button', { name: /Really delete/ }));
    expect(geometry().floors).toHaveLength(1);
    expect(geometry().floors[0].stairs ?? []).toEqual([]); // the stair led to the deleted floor
    expect(store.getState().floorId).toBe('f0');
  });
});

describe('plan: corners and the room tool', () => {
  it('drags a corner in one undo step and inserts and removes corners', () => {
    renderWith(<PlanView labelFor={label} />);
    const svg = screen.getByRole('img', { name: 'Floor plan' });
    const before = room()?.outline.length ?? 0;
    fireEvent.pointerDown(screen.getByTestId('corner-add-0'));
    expect(room()?.outline).toHaveLength(before + 1);
    fireEvent.doubleClick(screen.getByTestId('corner-1'));
    expect(room()?.outline).toHaveLength(before);

    const start = room()?.outline[2];
    fireEvent.pointerDown(screen.getByTestId('corner-2'));
    fireEvent.pointerMove(svg, { clientX: 0.2, clientY: 0.2 });
    fireEvent.pointerMove(svg, { clientX: 0.3, clientY: 0.25 });
    fireEvent.pointerUp(svg);
    const moved = room()?.outline[2];
    expect(moved).not.toEqual(start);
    store.getState().undo();
    expect(room()?.outline[2]).toEqual(start);
  });

  it('draws a room of any shape corner by corner and closes it with Enter', () => {
    store.getState().setTool('room');
    renderWith(<PlanView labelFor={label} />);
    const svg = screen.getByRole('img', { name: 'Floor plan' });
    for (const [x, y] of [
      [0.05, 0.05],
      [0.3, 0.05],
      [0.05, 0.3],
    ] as const) {
      fireEvent.pointerDown(svg, { clientX: x, clientY: y });
    }
    fireEvent.keyDown(window, { key: 'Enter' });
    const rooms = geometry().floors[0].rooms;
    expect(rooms).toHaveLength(2);
    expect(rooms[1]?.outline).toHaveLength(3);
    expect(geometry().floors[0].walls).toHaveLength(4 + 3);
    expect(store.getState().selection).toEqual({ kind: 'room', id: rooms[1]?.id });
  });

  it('refuses a crossing shape and starts again on Esc', () => {
    store.getState().setTool('room');
    renderWith(<PlanView labelFor={label} />);
    const svg = screen.getByRole('img', { name: 'Floor plan' });
    for (const [x, y] of [
      [0.05, 0.05],
      [0.4, 0.4],
      [0.4, 0.05],
      [0.05, 0.4],
    ] as const) {
      fireEvent.pointerDown(svg, { clientX: x, clientY: y });
    }
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(geometry().floors[0].rooms).toHaveLength(1);
    expect(screen.getByText(/shape is not valid/)).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByText(/Click the corners of the room/)).toBeTruthy();
  });
});
