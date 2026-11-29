// Renders every photo in out/specs.json with the web app's /synthetic page (same three.js renderer
// as the product) and saves JPEGs next to the specs. Needs a running web server.
// Usage: node render.mjs [--base http://localhost:5173] [--out DIR]
/* global document, window -- evaluated in the browser page by Playwright */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const arg = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
const base = arg('--base') ?? 'http://localhost:5173';
const out = resolve(arg('--out') ?? join(here, 'out'));
const require = createRequire(join(here, '..', '..', '..', 'web', 'package.json'));
const { chromium } = require('@playwright/test');

const specs = JSON.parse(readFileSync(join(out, 'specs.json'), 'utf8'));
mkdirSync(join(out, 'images'), { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
let n = 0;
for (const room of specs.rooms) {
  for (const photo of room.photos) {
    const file = join(out, 'images', `${photo.id}.jpg`);
    if (existsSync(file)) continue;
    const page = await browser.newPage({ viewport: { width: photo.width, height: photo.height } });
    await page.addInitScript((spec) => {
      window.__HOMETWIN_SYNTH__ = spec;
    }, photo);
    await page.goto(`${base}/synthetic`);
    await page.waitForFunction(() => document.body.dataset.synthReady === 'true' || document.body.dataset.synthError, null, { timeout: 60_000 });
    const error = await page.evaluate(() => document.body.dataset.synthError);
    if (error) throw new Error(`${photo.id}: ${error}`);
    const dataUrl = await page.evaluate(() => document.querySelector('[data-testid="synthetic"]').toDataURL('image/jpeg', 0.92));
    writeFileSync(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
    await page.close();
    n += 1;
  }
}
await browser.close();
console.log(`rendered ${n} photos -> ${join(out, 'images')}`);
