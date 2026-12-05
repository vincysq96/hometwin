import type { CatalogAsset } from '@hometwin/catalog';
import { validateScene } from '@hometwin/scene-schema';
import sampleScene from '@hometwin/scene-schema/fixtures/valid/three-rooms.json';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n/design';
import CommandPalette from './CommandPalette';
import { filterCommands, useCommandShortcut, type Command } from './commands';
import { furnishSample } from './sample';
import { readChoice, resolveTheme } from './theme';

const cmd = (id: string, label: string, keywords?: string): Command => ({
  id,
  label,
  group: 'View',
  ...(keywords ? { keywords } : {}),
  run: vi.fn(),
});

describe('command filter', () => {
  const list = [
    cmd('a', 'Theme: Studio'),
    cmd('b', 'Go to room: Cucina', 'kitchen'),
    cmd('c', 'Città'),
  ];
  it('matches every word, ignoring case and accents', () => {
    expect(filterCommands(list, '').map((c) => c.id)).toEqual(['a', 'b', 'c']);
    expect(filterCommands(list, 'studio theme').map((c) => c.id)).toEqual(['a']);
    expect(filterCommands(list, 'KITCHEN').map((c) => c.id)).toEqual(['b']);
    expect(filterCommands(list, 'citta').map((c) => c.id)).toEqual(['c']);
    expect(filterCommands(list, 'zzz')).toEqual([]);
  });
});

function Harness({ commands }: { commands: Command[] }) {
  const [open, setOpen] = useState(false);
  useCommandShortcut(() => {
    setOpen(true);
  });
  return <CommandPalette open={open} onOpenChange={setOpen} commands={commands} />;
}

describe('command palette', () => {
  it('opens on Ctrl+K, filters, moves with the arrows and runs with Enter', async () => {
    const commands = [
      cmd('a', 'Theme: Studio'),
      cmd('b', 'Theme: Glass'),
      cmd('c', 'Reset the view'),
    ];
    render(<Harness commands={commands} />);
    await userEvent.keyboard('{Control>}k{/Control}');
    const input = screen.getByRole('combobox');
    expect(screen.getAllByRole('option')).toHaveLength(3);
    await userEvent.type(input, 'theme');
    expect(screen.getAllByRole('option')).toHaveLength(2);
    await userEvent.keyboard('{ArrowDown}{Enter}');
    expect(commands[1]?.run).toHaveBeenCalledOnce();
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('says when nothing matches', async () => {
    render(<Harness commands={[cmd('a', 'Theme: Studio')]} />);
    await userEvent.keyboard('{Control>}k{/Control}');
    await userEvent.type(screen.getByRole('combobox'), 'xyz');
    expect(screen.getByText('Nothing found')).toBeTruthy();
  });
});

describe('theme', () => {
  beforeEach(() => {
    localStorage.clear();
  });
  it('follows the system unless a theme was chosen', () => {
    expect(readChoice()).toBe('system');
    expect(resolveTheme('system', true)).toBe('glass');
    expect(resolveTheme('system', false)).toBe('studio');
    localStorage.setItem('hometwin.theme', 'glass');
    expect(readChoice()).toBe('glass');
    expect(resolveTheme('glass', false)).toBe('glass');
    localStorage.setItem('hometwin.theme', 'neon');
    expect(readChoice()).toBe('system');
  });
});

describe('sample home', () => {
  it('furnishes the fixture with catalogue models and stays a valid scene', () => {
    const scene = validateScene(sampleScene);
    if (!scene.ok) throw new Error('fixture');
    const asset = (id: string) =>
      [id, { id, dimensions: { x: 0.5, y: 0.5, z: 0.5 } } as unknown as CatalogAsset] as const;
    const assets = new Map(
      ['sofa-modern-3', 'chair-dining', 'bed-double-gothic'].map((id) => asset(id)),
    );
    const variant = furnishSample(scene.value.variant, scene.value.geometry.floors[0].id, assets);
    // Only models present in the catalogue are placed.
    expect(variant.furniture.map((f) => f.assetId).sort()).toEqual([
      'bed-double-gothic',
      'chair-dining',
      'chair-dining',
      'chair-dining',
      'chair-dining',
      'sofa-modern-3',
    ]);
    expect(validateScene({ ...sampleScene, variant }).ok).toBe(true);
  });
});
