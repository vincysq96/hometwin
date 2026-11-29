import { writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { demoPassword } from './helpers';

/**
 * Performance probe for the brief's reference scene: 6 rooms and 80 furniture items.
 * Seeds the scene through the API, then measures editor load time and 3D frame rate in walk mode
 * (continuous rendering). Headless Chromium uses SwiftShader (CPU rendering), a pessimistic lower
 * bound; run headed (`--headed`) for the GPU figure. The renderer string is recorded with the FPS
 * (capped by the display refresh rate) in test-results/perf.json.
 */
test('perf: 6 rooms and 80 items', async ({ page }) => {
  test.skip(!demoPassword, 'KEYCLOAK_DEMO_PASSWORD not set (run make setup)');
  test.setTimeout(120_000);
  await page.goto('/');
  await expect(page.getByText('Signed in as Demo User')).toBeVisible();

  const homeId = await page.evaluate(async () => {
    const session = (await (await fetch('/api/auth/session')).json()) as { csrfToken: string };
    const headers = { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrfToken };
    const home = (await (
      await fetch('/api/v1/homes', {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: `Perf ${Date.now()}` }),
      })
    ).json()) as { id: string };
    const rooms: unknown[] = [];
    const walls: unknown[] = [];
    for (let i = 0; i < 6; i++) {
      const x0 = (i % 3) * 5;
      const z0 = Math.floor(i / 3) * 5;
      const pts = [
        { x: x0, z: z0 },
        { x: x0 + 5, z: z0 },
        { x: x0 + 5, z: z0 + 5 },
        { x: x0, z: z0 + 5 },
      ];
      rooms.push({
        id: `r${i}`,
        name: `Room ${i + 1}`,
        type: 'other',
        outline: pts,
        ceilingHeight: 2.7,
      });
      pts.forEach((p, k) =>
        walls.push({
          id: `w${i}-${k}`,
          start: p,
          end: pts[(k + 1) % 4],
          thickness: 0.1,
          height: 2.7,
        }),
      );
    }
    const geometry = {
      schemaVersion: 1,
      floors: [{ id: 'floor-0', name: 'G', level: 0, elevation: 0, rooms, walls, openings: [] }],
    };
    await fetch(`/api/v1/homes/${home.id}/geometry`, {
      method: 'PUT',
      headers: { ...headers, 'If-Match': '"1"' },
      body: JSON.stringify(geometry),
    });
    const catalog = (await (await fetch('/catalog/catalog.json')).json()) as {
      assets: { id: string; dimensions: { x: number; y: number; z: number } }[];
    };
    const furniture = Array.from({ length: 80 }, (_, n) => {
      const a = catalog.assets[n % catalog.assets.length];
      if (!a) throw new Error('empty catalogue');
      const room = n % 6;
      const slot = Math.floor(n / 6);
      return {
        id: `f${n}`,
        assetId: a.id,
        floorId: 'floor-0',
        roomId: `r${room}`,
        position: {
          x: (room % 3) * 5 + 0.8 + (slot % 4) * 1.1,
          y: 0,
          z: Math.floor(room / 3) * 5 + 0.8 + Math.floor(slot / 4) * 1.1,
        },
        rotationY: 0,
        scale: { x: 1, y: 1, z: 1 },
        dimensions: a.dimensions,
      };
    });
    const variants = (await (await fetch(`/api/v1/homes/${home.id}/variants`)).json()) as {
      id: string;
    }[];
    await fetch(`/api/v1/variants/${variants[0]?.id ?? ''}`, {
      method: 'PATCH',
      headers: { ...headers, 'If-Match': '"1"' },
      body: JSON.stringify({ layout: { schemaVersion: 1, furniture, materials: [] } }),
    });
    return home.id;
  });

  const t0 = Date.now();
  await page.goto(`/homes/${homeId}`);
  await expect(
    page.getByRole('img', { name: 'Floor plan' }).getByText('Room 6', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('img', { name: '3D view of the home' }).locator('canvas'),
  ).toBeVisible();
  const editorReadyMs = Date.now() - t0;
  // Wait until every distinct model has been fetched.
  await page.waitForLoadState('networkidle');
  const modelsLoadedMs = Date.now() - t0;

  await page.getByRole('toolbar').getByLabel('Camera').selectOption('walk');
  await expect(
    page.getByRole('img', { name: '3D view of the home' }).locator('canvas'),
  ).toBeVisible();
  // Switching camera mode remounts the canvas (new WebGL context: textures re-uploaded, shaders
  // compiled), so warm up before measuring steady-state frames.
  const measure = (ms: number) =>
    page.evaluate(
      (duration) =>
        new Promise<number>((resolve) => {
          let frames = 0;
          const start = performance.now();
          const tick = () => {
            frames++;
            if (performance.now() - start < duration) requestAnimationFrame(tick);
            else resolve((frames * 1000) / (performance.now() - start));
          };
          requestAnimationFrame(tick);
        }),
      ms,
    );
  const warmupFps = await measure(3000);
  const fps = await measure(5000);
  // Which rasteriser produced the frames: SwiftShader (CPU, headless CI) or a real GPU (headed).
  const renderer = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    return ext && gl ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : 'unknown';
  });
  const result = {
    rooms: 6,
    items: 80,
    editorReadyMs,
    modelsLoadedMs,
    warmupFps: Math.round(warmupFps * 10) / 10,
    fps: Math.round(fps * 10) / 10,
    renderer,
  };
  writeFileSync('test-results/perf.json', JSON.stringify(result, null, 2));
  test.info().annotations.push({ type: 'perf', description: JSON.stringify(result) });
  expect(editorReadyMs).toBeLessThan(10_000);
});
