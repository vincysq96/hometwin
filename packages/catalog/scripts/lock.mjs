// Resolves every source in catalog.sources.json to concrete file URLs + SHA-256 and metadata
// (licence, authors, published dimensions) via the Poly Haven API, writing catalog.lock.json.
// Run by maintainers when the source list changes; the build only trusts the lockfile.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { assets } = JSON.parse(readFileSync(join(root, 'catalog.sources.json'), 'utf8'));
const { materials } = JSON.parse(readFileSync(join(root, 'materials.sources.json'), 'utf8'));
const API = 'https://api.polyhaven.com';
const UA = { 'User-Agent': 'hometwin-catalog-lock' };

async function json(url) {
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

async function sha256(url) {
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return createHash('sha256')
    .update(Buffer.from(await res.arrayBuffer()))
    .digest('hex');
}

// --materials: refresh only the surface materials and keep the furniture entries as they are.
const materialsOnly = process.argv.includes('--materials');
const out = materialsOnly
  ? { ...JSON.parse(readFileSync(join(root, 'catalog.lock.json'), 'utf8')), materials: {} }
  : { version: 1, resolution: '1k', assets: {}, materials: {} };
for (const a of materialsOnly ? [] : assets) {
  const [info, files] = await Promise.all([
    json(`${API}/info/${a.sourceId}`),
    json(`${API}/files/${a.sourceId}`),
  ]);
  const gltf = files.gltf['1k'].gltf;
  const entries = [{ path: gltf.url.split('/').pop(), url: gltf.url }].concat(
    Object.entries(gltf.include ?? {}).map(([path, f]) => ({ path, url: f.url })),
  );
  for (const e of entries) e.sha256 = await sha256(e.url);
  out.assets[a.id] = {
    sourceId: a.sourceId,
    license: 'CC0-1.0', // Poly Haven: all assets CC0 (https://polyhaven.com/license)
    authors: Object.keys(info.authors ?? {}),
    sourceUrl: `https://polyhaven.com/a/${a.sourceId}`,
    publishedDimensionsMm: info.dimensions,
    files: entries,
  };
  console.log(`locked ${a.id} (${entries.length} files)`);
}
// Surface textures (M4): the 1k diffuse map; M7 adds the roughness and OpenGL normal maps when
// Poly Haven has them. Paints need nothing.
for (const m of materials.filter((x) => x.source === 'polyhaven')) {
  const [info, files] = await Promise.all([
    json(`${API}/info/${m.sourceId}`),
    json(`${API}/files/${m.sourceId}`),
  ]);
  const url = files.Diffuse['1k'].jpg.url;
  const maps = {};
  for (const [key, name] of [
    ['Rough', 'rough'],
    ['nor_gl', 'normal'],
  ]) {
    const u = files[key]?.['1k']?.jpg?.url;
    if (u) maps[name] = { path: u.split('/').pop(), url: u, sha256: await sha256(u) };
  }
  out.materials[m.id] = {
    sourceId: m.sourceId,
    license: 'CC0-1.0',
    authors: Object.keys(info.authors ?? {}),
    sourceUrl: `https://polyhaven.com/a/${m.sourceId}`,
    // Real size of the texture in millimetres (Poly Haven "dimensions").
    tileSizeMm: info.dimensions?.[0] ?? null,
    file: { path: url.split('/').pop(), url, sha256: await sha256(url) },
    maps,
  };
  console.log(`locked material ${m.id}`);
}
writeFileSync(join(root, 'catalog.lock.json'), JSON.stringify(out, null, 2) + '\n');
