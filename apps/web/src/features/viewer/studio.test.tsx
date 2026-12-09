import { validateScene } from '@hometwin/scene-schema';
import attic from '@hometwin/scene-schema/fixtures/valid/v2-two-floors-attic.json';
import { act, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { LookControls } from './LookControls';
import {
  cutHeight,
  DEFAULT_CUT,
  parseCut,
  parseQuality,
  setAutoQuality,
  useRenderPrefs,
} from './render-prefs';
import { presetPose, PLINTH, studioFrame } from './studio-frame';

beforeEach(() => {
  localStorage.clear();
});

describe('render preferences', () => {
  it('parses stored values and falls back to the defaults', () => {
    expect(parseQuality(null)).toBe('auto');
    expect(parseQuality('high')).toBe('high');
    expect(parseQuality('ultra')).toBe('auto');
    expect(parseCut(null)).toBe(DEFAULT_CUT);
    expect(parseCut('0.9')).toBe(0.9);
    expect(parseCut('full')).toBe('full');
    expect(parseCut('3')).toBe(DEFAULT_CUT); // not one of the offered heights
    expect(cutHeight('full')).toBeUndefined();
    expect(cutHeight(1.6)).toBe(1.6);
  });

  it('shares the choice between components and follows the GPU when on auto', () => {
    const a = renderHook(() => useRenderPrefs());
    const b = renderHook(() => useRenderPrefs());
    act(() => {
      setAutoQuality('fast');
    });
    expect(a.result.current.level).toBe('fast');
    act(() => {
      a.result.current.setQuality('high');
      a.result.current.setCut('full');
    });
    expect(b.result.current.level).toBe('high');
    expect(b.result.current.cut).toBe('full');
    expect(localStorage.getItem('hometwin.quality')).toBe('high');
    act(() => {
      b.result.current.setQuality('auto');
    });
    expect(a.result.current.level).toBe('fast');
    expect(localStorage.getItem('hometwin.quality')).toBeNull();
  });

  it('look controls change the shared preferences', async () => {
    let reset = 0;
    let preset = 'isometric';
    render(
      <LookControls
        camera={{
          preset: 'isometric',
          setPreset: (p) => {
            preset = p;
          },
          reset: () => {
            reset += 1;
          },
        }}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Full height' }));
    expect(localStorage.getItem('hometwin.cut')).toBe('full');
    expect(screen.getByRole('button', { name: 'Full height' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Balanced' }));
    expect(localStorage.getItem('hometwin.quality')).toBe('balanced');
    await userEvent.click(screen.getByRole('button', { name: 'Perspective' }));
    expect(preset).toBe('perspective');
    await userEvent.click(screen.getByRole('button', { name: 'Reset the view' }));
    expect(reset).toBe(1);
  });
});

describe('studio framing', () => {
  const r = validateScene(attic);
  if (!r.ok) throw new Error('fixture');
  const g = r.value.geometry;

  it('shows the top floor and those below by default, or up to the active floor', () => {
    const top = studioFrame(g);
    expect(top.floors).toHaveLength(g.floors.length);
    const ground = g.floors.reduce((a, b) => (b.elevation < a.elevation ? b : a));
    const low = studioFrame(g, ground.id);
    expect(low.floors.map((f) => f.id)).toEqual([ground.id]);
    expect(low.active.id).toBe(ground.id);
    expect(low.groundY).toBeCloseTo(ground.elevation - PLINTH);
    expect(top.center[1]).toBeGreaterThan(low.center[1]);
  });

  it('frames the home from the viewer side with a narrow lens in isometric', () => {
    const iso = presetPose('isometric', [0, 0, 0], 5);
    const persp = presetPose('perspective', [0, 0, 0], 5);
    expect(iso.fov).toBeLessThan(persp.fov);
    expect(iso.position[0]).toBeGreaterThan(0);
    expect(iso.position[2]).toBeGreaterThan(0);
    // The narrow lens stands further away to frame the same radius.
    expect(Math.hypot(...iso.position)).toBeGreaterThan(Math.hypot(...persp.position));
  });
});
