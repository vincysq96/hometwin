import { expect, test, type Page } from '@playwright/test';
import { collectProblems, demoPassword, expectNoA11yViolations } from './helpers';

/** Reads the persisted scene through the API (same session cookie as the page). */
async function persistedScene(page: Page, homeId: string) {
  return page.evaluate(async (id) => {
    const g = (await (await fetch(`/api/v1/homes/${id}/geometry`)).json()) as { geometry: unknown };
    const variants = (await (await fetch(`/api/v1/homes/${id}/variants`)).json()) as {
      id: string;
    }[];
    const first = variants[0];
    if (!first) throw new Error('no variant');
    const v = (await (await fetch(`/api/v1/variants/${first.id}`)).json()) as { layout: unknown };
    return { geometry: g.geometry, layout: v.layout, variants: variants.length };
  }, homeId);
}

async function addFromCatalogue(page: Page, search: string, name: string) {
  const search_ = page.getByLabel('Search');
  await search_.fill(search);
  await page.getByRole('button', { name: `Add ${name}` }).click();
  await expect(page.getByRole('heading', { name: new RegExp(`Furniture: ${name}`) })).toBeVisible();
}

test('M1 acceptance: create a 3-room home, furnish it, save, reopen identical', async ({
  page,
}) => {
  test.skip(!demoPassword, 'KEYCLOAK_DEMO_PASSWORD not set (run make setup)');
  test.setTimeout(120_000);
  const problems = collectProblems(page);
  const glbResponses: number[] = [];
  page.on('response', (r) => {
    if (r.url().endsWith('.glb')) glbResponses.push(r.status());
  });

  await page.goto('/');
  await expect(page.getByText('Signed in as Demo User')).toBeVisible();
  const homeName = `Acceptance ${Date.now()}`;
  await page.getByRole('button', { name: 'New home' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill(homeName);
  await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click();
  await page.getByRole('link', { name: homeName }).click();
  await expect(page.getByRole('toolbar', { name: 'Editor tools' })).toBeVisible();
  const homeId = /\/homes\/([0-9a-f-]+)/.exec(page.url())?.[1] ?? '';

  // 1. Three rooms from a text description (Italian, as in the brief).
  await page
    .getByLabel('Describe your rooms')
    .fill(
      'soggiorno 5x4 m, altezza 2,70, finestra sulla parete nord larga 1,2 m, porta a est\n' +
        'cucina 3x4, finestra a sud\n' +
        'camera da letto 4x3,5, finestra a ovest, porta a nord',
    );
  await page.getByRole('button', { name: 'Add 3 rooms' }).click();
  const plan = page.getByRole('img', { name: 'Floor plan' });
  for (const room of ['Soggiorno', 'Cucina', 'Camera da letto']) {
    await expect(plan.getByText(room, { exact: true })).toBeVisible();
  }

  // 2. Furnish: select a room so items land in it, add from the CC0 catalogue.
  await page.getByRole('button', { name: 'Soggiorno', exact: true }).click();
  await addFromCatalogue(page, 'sofa', 'Leather sofa');
  await page.getByRole('button', { name: 'Snap to nearest wall' }).click();
  await addFromCatalogue(page, 'coffee', 'Modern coffee table');
  await page.getByRole('button', { name: 'Cucina', exact: true }).click();
  await addFromCatalogue(page, 'round', 'Round wooden table');
  await page.getByRole('button', { name: 'Camera da letto', exact: true }).click();
  await addFromCatalogue(page, 'double', 'Carved double bed');

  // 3. Move and rotate with the keyboard (accessible path), then undo/redo once.
  await page.getByRole('img', { name: 'Floor plan' }).click({ position: { x: 5, y: 5 } }); // focus page, deselect
  await page.getByRole('button', { name: 'Carved double bed', exact: true }).click();
  await page.locator('body').focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('r');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+Shift+z');
  await expect(page.getByLabel('Rotation (°)')).toHaveValue('15');

  // 4. Autosave.
  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible({
    timeout: 15_000,
  });
  const saved = await persistedScene(page, homeId);
  const layout = saved.layout as { furniture: { label?: string; rotationY: number }[] };
  expect(layout.furniture.map((f) => f.label).sort()).toEqual(
    ['Carved double bed', 'Leather sofa', 'Modern coffee table', 'Round wooden table'].sort(),
  );

  // 5. The 3D view loads the real catalogue models.
  await expect(
    page.getByRole('img', { name: '3D view of the home' }).locator('canvas'),
  ).toBeVisible();
  await expect
    .poll(() => glbResponses.filter((s) => s === 200).length, { timeout: 30_000 })
    .toBeGreaterThanOrEqual(4);
  await page.screenshot({ path: 'test-results/m1-editor.png', fullPage: true });

  await expectNoA11yViolations(page, ['.plan-svg']);

  // 6. Reopen: identical documents, same plan.
  await page.reload();
  await expect(page.getByRole('toolbar', { name: 'Editor tools' })).toBeVisible();
  for (const room of ['Soggiorno', 'Cucina', 'Camera da letto']) {
    await expect(plan.getByText(room, { exact: true })).toBeVisible();
  }
  const reopened = await persistedScene(page, homeId);
  expect(reopened).toEqual(saved);
  await expect(page.getByRole('button', { name: 'Carved double bed', exact: true })).toBeVisible();

  expect(problems.filter((p) => !p.includes('Failed to load resource'))).toEqual([]);
});
