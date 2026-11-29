import type { CatalogAsset, CatalogMaterial } from '@hometwin/catalog';
import type { HomeScene } from '@hometwin/scene-schema';
import type { Object3D } from 'three';

/** Safe, readable download name: "my-home-variant-a.png". */
export function exportFileName(home: string, variant: string, extension: 'png' | 'glb'): string {
  const slug = (s: string) =>
    s
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40);
  const name = [slug(home), slug(variant)].filter(Boolean).join('-') || 'hometwin';
  return `${name}.${extension}`;
}

export interface ExportCredit {
  id: string;
  name: string;
  license: string;
  authors: string[];
  sourceUrl?: string;
}

export interface ExportMetadata {
  generator: string;
  home: string;
  variant: string;
  style: string | null;
  /** Every catalogue asset and material in the export, with its licence (all CC0 today). */
  credits: ExportCredit[];
}

/** Metadata written into the GLB (asset extras): what is inside and under which licence. */
export function exportMetadata(
  home: string,
  variant: string,
  layout: HomeScene['variant'],
  assets: ReadonlyMap<string, CatalogAsset>,
  materials: ReadonlyMap<string, CatalogMaterial>,
): ExportMetadata {
  const credits = new Map<string, ExportCredit>();
  const credit = (x: CatalogAsset | CatalogMaterial | undefined) => {
    if (!x || credits.has(x.id)) return;
    credits.set(x.id, {
      id: x.id,
      name: x.name,
      license: x.license,
      authors: [...x.authors],
      ...(x.sourceUrl ? { sourceUrl: x.sourceUrl } : {}),
    });
  };
  for (const item of layout.furniture) credit(assets.get(item.assetId));
  for (const m of layout.materials) credit(materials.get(m.materialId));
  return {
    generator: 'HomeTwin',
    home,
    variant,
    style: layout.styleId ?? null,
    credits: [...credits.values()].sort((a, b) => a.id.localeCompare(b.id)),
  };
}

/** Binary glTF of `root` (three.js GLTFExporter, loaded on demand to keep it out of the bundle). */
export async function exportGlb(root: Object3D, meta: ExportMetadata): Promise<Blob> {
  const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js');
  const previous = root.userData;
  root.userData = { ...previous, hometwin: meta }; // becomes the root node's extras
  try {
    const result = await new GLTFExporter().parseAsync(root, { binary: true, onlyVisible: true });
    if (!(result instanceof ArrayBuffer)) throw new Error('GLTFExporter did not return binary');
    return new Blob([result], { type: 'model/gltf-binary' });
  } finally {
    root.userData = previous;
  }
}

/** PNG of a WebGL canvas (rendered with preserveDrawingBuffer). */
export function canvasPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('Canvas could not be encoded'));
    }, 'image/png');
  });
}

export function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}
