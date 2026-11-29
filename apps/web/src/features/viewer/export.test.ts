import type { CatalogAsset, CatalogMaterial } from '@hometwin/catalog';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { createCameraLink } from './camera-link';
import { exportFileName, exportGlb, exportMetadata } from './export';

describe('exportFileName', () => {
  it('builds safe readable names', () => {
    expect(exportFileName('Casa Più Bella', 'Variante 2 / Japandi', 'png')).toBe(
      'casa-piu-bella-variante-2-japandi.png',
    );
    expect(exportFileName('../../etc', '', 'glb')).toBe('etc.glb');
    expect(exportFileName('', '', 'glb')).toBe('hometwin.glb');
  });
});

describe('exportMetadata', () => {
  it('credits every asset and material used, once, with its licence', () => {
    const asset = {
      id: 'sofa',
      name: 'Sofa',
      license: 'CC0-1.0',
      authors: ['A'],
      sourceUrl: 'https://polyhaven.com/a/sofa',
    } as CatalogAsset;
    const paint = {
      id: 'paint-white',
      name: 'White',
      license: 'CC0-1.0',
      authors: ['HomeTwin contributors'],
    } as CatalogMaterial;
    const meta = exportMetadata(
      'Home',
      'Variant',
      {
        schemaVersion: 1,
        styleId: 'minimal',
        furniture: [{ assetId: 'sofa' }, { assetId: 'sofa' }, { assetId: 'unknown' }] as never,
        materials: [
          { targetKind: 'wall', targetId: 'w1', materialId: 'paint-white' },
          { targetKind: 'wall', targetId: 'w2', materialId: 'paint-white' },
        ],
      },
      new Map([['sofa', asset]]),
      new Map([['paint-white', paint]]),
    );
    expect(meta).toEqual({
      generator: 'HomeTwin',
      home: 'Home',
      variant: 'Variant',
      style: 'minimal',
      credits: [
        {
          id: 'paint-white',
          name: 'White',
          license: 'CC0-1.0',
          authors: ['HomeTwin contributors'],
        },
        {
          id: 'sofa',
          name: 'Sofa',
          license: 'CC0-1.0',
          authors: ['A'],
          sourceUrl: 'https://polyhaven.com/a/sofa',
        },
      ],
    });
  });
});

describe('exportGlb', () => {
  it('writes a binary glTF with the metadata in the root extras, leaving the scene untouched', async () => {
    const root = new Group();
    root.name = 'home';
    root.userData = { keep: true };
    root.add(new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ color: '#ff0000' })));
    const meta = { generator: 'HomeTwin', home: 'h', variant: 'v', style: null, credits: [] };
    const blob = await exportGlb(root, meta);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect(new TextDecoder().decode(bytes.slice(0, 4))).toBe('glTF');
    const jsonLength = new DataView(bytes.buffer).getUint32(12, true);
    const json = JSON.parse(new TextDecoder().decode(bytes.slice(20, 20 + jsonLength))) as {
      nodes: { name?: string; extras?: { hometwin?: unknown } }[];
    };
    expect(json.nodes.find((n) => n.name === 'home')?.extras?.hometwin).toEqual(meta);
    expect(root.userData).toEqual({ keep: true });
  });
});

describe('createCameraLink', () => {
  it('forwards a move to the other views without echoing it back, and can be paused', () => {
    const link = createCameraLink();
    const got: string[] = [];
    const pose = {
      position: [1, 2, 3] as [number, number, number],
      target: [0, 0, 0] as [number, number, number],
    };
    const offA = link.subscribe('a', () => {
      got.push('a');
      link.publish('a', pose); // a view moved by the link reacts with its own change event
    });
    link.subscribe('b', () => got.push('b'));
    link.publish('b', pose);
    expect(got).toEqual(['a']);
    link.enabled = false;
    link.publish('a', pose);
    expect(got).toEqual(['a']);
    link.enabled = true;
    offA();
    link.publish('b', pose);
    expect(got).toEqual(['a']);
  });
});
