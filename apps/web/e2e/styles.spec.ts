import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { collectProblems, demoPassword, expectNoA11yViolations } from './helpers';

test('M4: duplicate a variant, apply a style, compare side by side, export PNG and GLB', async ({
  page,
}) => {
  test.skip(!demoPassword, 'KEYCLOAK_DEMO_PASSWORD not set (run make setup)');
  test.setTimeout(180_000);
  const problems = collectProblems(page);

  await page.goto('/');
  const homeName = `Styles ${Date.now()}`;
  await page.getByRole('button', { name: 'New home' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill(homeName);
  await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click();
  await page.getByRole('link', { name: homeName }).click();

  // A furnished home: two rooms (one wet) and a classic sofa.
  await page.getByLabel('Describe your rooms').fill('soggiorno 5x4\nbagno 2x2');
  await page.getByRole('button', { name: 'Add 2 rooms' }).click();
  await page.getByRole('button', { name: 'Soggiorno', exact: true }).click();
  await page.getByLabel('Search').fill('classic sofa');
  await page.getByRole('button', { name: 'Add Classic sofa' }).click();

  // Keep the original: work on a copy.
  await page.getByRole('button', { name: 'Duplicate variant' }).click();
  await expect(page.getByLabel('Variant').locator('option')).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Classic sofa', exact: true })).toBeVisible();
  const styles = page.getByRole('region', { name: 'Styles' });
  await styles.getByLabel('Style', { exact: true }).selectOption('industrial');
  await expect(styles.getByRole('status')).toContainText('2 floors, 8 walls and 1 pieces');
  await styles.getByRole('button', { name: 'Apply Industrial' }).click();
  await expect(styles.getByText('Current style: Industrial')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible({
    timeout: 15_000,
  });

  // Side by side: original vs styled copy, then export both formats.
  await page.getByRole('button', { name: 'Compare and export' }).click();
  await expect(page.getByRole('heading', { name: 'Compare variants' })).toBeVisible();
  const right = page.getByRole('region', { name: 'Right variant' });
  const left = page.getByRole('region', { name: 'Left variant' });
  await expect(left.getByText('Current style: Industrial')).toBeVisible();
  await expect(right.getByText('Current style: no style')).toBeVisible();
  await expect(page.locator('.compare canvas')).toHaveCount(2);
  await expectNoA11yViolations(page, ['.compare .viewer']);
  await page.waitForTimeout(1500); // let textures and models arrive before the screenshot

  const shot = test.info().outputPath('compare.png');
  await page.locator('.compare').screenshot({ path: shot });
  await test.info().attach('compare', { path: shot, contentType: 'image/png' });

  const [png] = await Promise.all([
    page.waitForEvent('download'),
    left.getByRole('button', { name: 'Screenshot (PNG)' }).click(),
  ]);
  expect(png.suggestedFilename()).toMatch(/industrial\.png$/);
  const pngBytes = readFileSync(await png.path());
  expect(pngBytes.subarray(1, 4).toString()).toBe('PNG');
  expect(pngBytes.length).toBeGreaterThan(10_000); // a real render, not a blank buffer

  const [glb] = await Promise.all([
    page.waitForEvent('download', { timeout: 60_000 }),
    left.getByRole('button', { name: 'Export 3D (GLB)' }).click(),
  ]);
  expect(glb.suggestedFilename()).toMatch(/\.glb$/);
  const glbBytes = readFileSync(await glb.path());
  expect(glbBytes.subarray(0, 4).toString()).toBe('glTF');
  const jsonLength = glbBytes.readUInt32LE(12);
  const json = JSON.parse(glbBytes.subarray(20, 20 + jsonLength).toString()) as {
    nodes: {
      name?: string;
      extras?: { hometwin?: { style: string; credits: { license: string }[] } };
    }[];
    meshes: unknown[];
  };
  const meta = json.nodes.find((n) => n.name === 'home')?.extras?.hometwin;
  expect(meta?.style).toBe('industrial');
  expect(meta?.credits.length).toBeGreaterThan(2);
  expect(meta?.credits.every((c) => c.license === 'CC0-1.0')).toBe(true);
  expect(json.meshes.length).toBeGreaterThan(8); // floors, walls and the sofa's meshes
  test.info().annotations.push({
    type: 'exports',
    description: `png ${pngBytes.length} B, glb ${glbBytes.length} B`,
  });
  expect(problems).toEqual([]);
});
