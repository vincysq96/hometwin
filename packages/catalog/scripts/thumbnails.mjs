/* global document -- evaluated in the browser page by Playwright */
// Renders catalogue thumbnails with the web app's own renderer (route /thumbnail) in headless
// Chromium, saves them as 256x256 WebP next to each asset, then the build includes them in
// catalog.json. Requires a running web server (default http://localhost:5173).
//
// Usage: node scripts/thumbnails.mjs [--base URL] [--out DIR]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const arg = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
const base = arg('--base') ?? 'http://localhost:5173';
const outDir = resolve(arg('--out') ?? join(root, '..', '..', 'apps', 'web', 'public', 'catalog'));

// Playwright is a dev dependency of the web app; resolve it from there.
const require = createRequire(join(root, '..', '..', 'apps', 'web', 'package.json'));
const { chromium } = require('@playwright/test');

const catalogPath = join(outDir, 'catalog.json');
if (!existsSync(catalogPath)) throw new Error(`Build the catalogue first (${catalogPath} missing)`);
const catalog = JSON.parse(readFileSync(catalogPath, 'utf8'));

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 256, height: 256 } });
let done = 0;
for (const asset of catalog.assets) {
  const size = Math.max(asset.dimensions.x, asset.dimensions.y, asset.dimensions.z);
  await page.goto(`${base}/thumbnail?file=${encodeURIComponent(asset.files.lod0)}&size=${size}`);
  await page.waitForFunction(() => document.body.dataset.thumbnailReady === 'true', null, {
    timeout: 30_000,
  });
  const png = await page.locator('[data-testid="thumbnail"] canvas').screenshot();
  const file = join(outDir, asset.id, 'thumbnail.webp');
  writeFileSync(file, await sharp(png).resize(256, 256).webp({ quality: 80 }).toBuffer());
  asset.files.thumbnail = `${asset.id}/thumbnail.webp`;
  done += 1;
}
await browser.close();
writeFileSync(catalogPath, JSON.stringify(catalog, null, 2) + '\n');
console.log(`thumbnails: ${done} rendered into ${outDir}`);
