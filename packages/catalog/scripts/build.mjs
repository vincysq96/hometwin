// Catalogue build (ADR 0012): download pinned sources, verify SHA-256, optimise with glTF-Transform,
// generate LOD1, measure real dimensions, check them against the published ones, validate every GLB
// with the Khronos glTF-Validator, and write catalog.json. Fails loudly on any problem.
//
// Also (M4, ADR 0015): surface materials (CC0 textures → 512 px WebP, or paint colours) and the
// declarative styles, validated and written into catalog.json.
//
// Usage: node scripts/build.mjs [--out DIR] [--only id1,id2]
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Logger, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import {
  center,
  cloneDocument,
  dedup,
  getBounds,
  meshopt,
  prune,
  simplify,
  textureCompress,
  weld,
} from '@gltf-transform/functions';
import validator from 'gltf-validator';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { validateMaterialSources, validateSources, validateStyles } from '../src/catalog.ts';
import { generate, toDocument, validateParams } from '../src/procedural/index.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const argValue = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const outDir = resolve(
  argValue('--out') ?? join(root, '..', '..', 'apps', 'web', 'public', 'catalog'),
);
const only = argValue('--only')?.split(',');
const cacheDir = join(root, '.cache', 'src');
const SIZE_TOLERANCE = 0.03;

const sources = JSON.parse(readFileSync(join(root, 'catalog.sources.json'), 'utf8')).assets;
const lock = JSON.parse(readFileSync(join(root, 'catalog.lock.json'), 'utf8'));
const materialSources = JSON.parse(
  readFileSync(join(root, 'materials.sources.json'), 'utf8'),
).materials;
const styles = JSON.parse(readFileSync(join(root, 'styles.json'), 'utf8')).styles;
const sourceProblems = validateSources(sources, validateParams);
if (sourceProblems.length) throw new Error(`catalog.sources.json: ${sourceProblems.join('; ')}`);
// Parametric pieces (M9, ADR 0021) are our own work, dedicated to the public domain like the paints.
const PROCEDURAL = {
  license: 'CC0-1.0',
  authors: ['HomeTwin contributors'],
  sourceUrl: 'https://github.com/vincysq96/hometwin/tree/main/packages/catalog/src/procedural',
};
const TEXTURE_PX = 512;

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

async function fetchVerified(file, dest) {
  if (existsSync(dest) && sha256(readFileSync(dest)) === file.sha256) return;
  const res = await fetch(file.url, { headers: { 'User-Agent': 'hometwin-catalog-build' } });
  if (!res.ok) throw new Error(`${file.url}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const actual = sha256(buf);
  if (actual !== file.sha256) {
    throw new Error(`Checksum mismatch for ${file.url}: expected ${file.sha256}, got ${actual}`);
  }
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, buf);
}

async function validate(bytes, label) {
  const report = await validator.validateBytes(new Uint8Array(bytes), { maxIssues: 20 });
  if (report.issues.numErrors > 0) {
    const msgs = report.issues.messages.filter((m) => m.severity === 0).map((m) => m.message);
    throw new Error(`${label}: glTF-Validator errors: ${msgs.join('; ')}`);
  }
  return report.issues.numWarnings;
}

const io = new NodeIO()
  .setLogger(new Logger(Logger.Verbosity.WARN))
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;

const round = (v) => Math.round(v * 1000) / 1000;
const assets = [];
let warnings = 0;

for (const src of sources) {
  if (only && !only.includes(src.id)) continue;
  let doc;
  let locked;
  if (src.source === 'procedural') {
    doc = toDocument(src.id, generate(src.generator, src.params));
    doc.setLogger(new Logger(Logger.Verbosity.WARN));
    locked = PROCEDURAL;
  } else {
    locked = lock.assets[src.id];
    if (!locked) throw new Error(`${src.id} is not in catalog.lock.json: run "pnpm lock"`);
    if (locked.license !== 'CC0-1.0')
      throw new Error(`${src.id}: licence ${locked.license} not allowed`);

    const srcDir = join(cacheDir, src.id);
    for (const f of locked.files) await fetchVerified(f, join(srcDir, f.path));

    doc = await io.read(join(srcDir, locked.files[0].path));
  }
  if (src.yawDegrees || src.scaleFactor) {
    // Correct facing (front = +Z, ADR 0003) and unit errors with a root node. Both corrections
    // are verified below against the published real-world dimensions.
    const scene = doc.getRoot().listScenes()[0];
    const pivot = doc.createNode('correction');
    const a = ((src.yawDegrees ?? 0) * Math.PI) / 180;
    pivot.setRotation([0, Math.sin(a / 2), 0, Math.cos(a / 2)]);
    const k = src.scaleFactor ?? 1;
    pivot.setScale([k, k, k]);
    for (const child of scene.listChildren()) {
      scene.removeChild(child);
      pivot.addChild(child);
    }
    scene.addChild(pivot);
  }
  await doc.transform(
    dedup(),
    prune(),
    weld(),
    center({ pivot: 'below' }), // bottom centre of the bounding box at the origin
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [1024, 1024] }),
  );
  const [min, max] = (() => {
    const b = getBounds(doc.getRoot().listScenes()[0]);
    return [b.min, b.max];
  })();
  const dimensions = {
    x: round(max[0] - min[0]),
    y: round(max[1] - min[1]),
    z: round(max[2] - min[2]),
  };
  const published = locked.publishedDimensionsMm;
  if (src.source === 'procedural') {
    // A generated piece must measure what its parameters say (x and z; y may include taps,
    // hobs and lids standing on top), within 1 mm.
    const p = src.params;
    const off = Math.max(Math.abs(dimensions.x - p.width), Math.abs(dimensions.z - p.depth));
    if (off > 0.001 || dimensions.y < p.height - 0.001)
      throw new Error(
        `${src.id}: measured ${JSON.stringify(dimensions)} differs from its parameters`,
      );
  } else if (published) {
    const ref = { x: published[0] / 1000, y: published[2] / 1000, z: published[1] / 1000 };
    const err = Math.max(...['x', 'y', 'z'].map((k) => Math.abs(dimensions[k] - ref[k]) / ref[k]));
    if (err > SIZE_TOLERANCE) {
      const swapped = Math.max(
        Math.abs(dimensions.x - ref.z) / ref.z,
        Math.abs(dimensions.z - ref.x) / ref.x,
      );
      const hint = swapped <= SIZE_TOLERANCE ? ' (X/Z swapped: set "yawDegrees": 90 or -90)' : '';
      throw new Error(
        `${src.id}: measured ${JSON.stringify(dimensions)} differs from published ${JSON.stringify(ref)} by ${(err * 100).toFixed(1)}%${hint}`,
      );
    }
  }

  const lod1Doc = cloneDocument(doc);
  lod1Doc.setLogger(new Logger(Logger.Verbosity.WARN));
  await lod1Doc.transform(
    weld(),
    simplify({ simplifier: MeshoptSimplifier, ratio: 0.25, error: 0.005 }),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [256, 256] }),
    prune(),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
  );
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));

  const assetOut = join(outDir, src.id);
  mkdirSync(assetOut, { recursive: true });
  const lod0 = await io.writeBinary(doc);
  const lod1 = await io.writeBinary(lod1Doc);
  warnings += await validate(lod0, `${src.id}/lod0`);
  warnings += await validate(lod1, `${src.id}/lod1`);
  writeFileSync(join(assetOut, 'lod0.glb'), lod0);
  writeFileSync(join(assetOut, 'lod1.glb'), lod1);
  const thumb = join(assetOut, 'thumbnail.webp');

  assets.push({
    id: src.id,
    name: src.name,
    category: src.category,
    styles: src.styles,
    placement: src.placement ?? 'floor',
    ...(src.elevation !== undefined ? { elevation: src.elevation } : {}),
    group: src.group ?? src.category,
    ...(src.names ? { names: src.names } : {}),
    dimensions,
    license: locked.license,
    authors: locked.authors,
    sourceUrl: locked.sourceUrl,
    files: {
      lod0: `${src.id}/lod0.glb`,
      lod1: `${src.id}/lod1.glb`,
      ...(existsSync(thumb) ? { thumbnail: `${src.id}/thumbnail.webp` } : {}),
    },
    bytes: { lod0: lod0.byteLength, lod1: lod1.byteLength },
  });
  console.log(
    `${src.id.padEnd(24)} ${JSON.stringify(dimensions)}  lod0 ${(lod0.byteLength / 1024).toFixed(0)} KiB  lod1 ${(lod1.byteLength / 1024).toFixed(0)} KiB`,
  );
}

const materialProblems = validateMaterialSources(materialSources);
if (materialProblems.length)
  throw new Error(`materials.sources.json: ${materialProblems.join('; ')}`);
const materials = [];
mkdirSync(join(outDir, 'materials'), { recursive: true });
for (const m of materialSources) {
  const base = { id: m.id, name: m.name, kind: m.kind, color: m.color, license: 'CC0-1.0' };
  if (m.source === 'paint') {
    materials.push({ ...base, authors: ['HomeTwin contributors'] });
    continue;
  }
  const locked = lock.materials?.[m.id];
  if (!locked) throw new Error(`material ${m.id} is not in catalog.lock.json: run "pnpm lock"`);
  if (locked.license !== 'CC0-1.0') throw new Error(`material ${m.id}: licence not allowed`);
  const src = join(cacheDir, 'materials', m.id, locked.file.path);
  await fetchVerified(locked.file, src);
  const webp = await sharp(src)
    .resize(TEXTURE_PX, TEXTURE_PX, { fit: 'cover' })
    .webp({ quality: 80 })
    .toBuffer();
  writeFileSync(join(outDir, 'materials', `${m.id}.webp`), webp);
  // Measured average colour: shown in the 2D plan and before the texture loads.
  const { channels } = await sharp(webp).stats();
  const hex = channels
    .slice(0, 3)
    .map((c) => Math.round(c.mean).toString(16).padStart(2, '0'))
    .join('');
  // M7: roughness and normal maps, same size; the normal map keeps its exact values (lossless).
  const extra = {};
  for (const [name, field] of [
    ['rough', 'roughnessMap'],
    ['normal', 'normalMap'],
  ]) {
    const map = locked.maps?.[name];
    if (!map) continue;
    const mapSrc = join(cacheDir, 'materials', m.id, map.path);
    await fetchVerified(map, mapSrc);
    const out = await sharp(mapSrc)
      .resize(TEXTURE_PX, TEXTURE_PX, { fit: 'cover' })
      .webp(name === 'normal' ? { lossless: true } : { quality: 80 })
      .toBuffer();
    writeFileSync(join(outDir, 'materials', `${m.id}-${name}.webp`), out);
    extra[field] = `materials/${m.id}-${name}.webp`;
  }
  materials.push({
    ...base,
    color: `#${hex}`,
    texture: `materials/${m.id}.webp`,
    ...extra,
    tileSize: round((locked.tileSizeMm ?? 2000) / 1000),
    authors: locked.authors,
    sourceUrl: locked.sourceUrl,
  });
  console.log(`material ${m.id.padEnd(24)} ${(webp.byteLength / 1024).toFixed(0)} KiB`);
}
const styleProblems = validateStyles(styles, materials);
if (styleProblems.length) throw new Error(`styles.json: ${styleProblems.join('; ')}`);

const catalog = {
  version: 1,
  generatedAt: new Date().toISOString(),
  assets,
  materials,
  styles,
};
writeFileSync(join(outDir, 'catalog.json'), JSON.stringify(catalog, null, 2) + '\n');
const total = assets.reduce((s, a) => s + a.bytes.lod0 + a.bytes.lod1, 0);
console.log(
  `catalog: ${materials.length} materials, ${styles.length} styles, ${assets.length} assets, ${(total / 1024 / 1024).toFixed(1)} MiB, ${warnings} validator warnings -> ${outDir}`,
);
