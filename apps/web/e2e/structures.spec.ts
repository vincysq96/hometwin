import { expect, test, type Page } from '@playwright/test';
import { collectProblems, demoPassword } from './helpers';

interface SavedGeometry {
  schemaVersion: number;
  floors: {
    name: string;
    elevation: number;
    rooms: {
      name: string;
      outline: unknown[];
      ceiling: { planes: unknown[]; preset: { kind: string } };
      beams?: unknown[];
      skylights?: unknown[];
    }[];
    stairs?: { toFloorId: string; steps: number }[];
    voids?: unknown[];
  }[];
}

async function savedGeometry(page: Page, homeId: string) {
  return page.evaluate(async (id) => {
    const r = await fetch(`/api/v1/homes/${id}/geometry`);
    return ((await r.json()) as { geometry: unknown }).geometry;
  }, homeId) as Promise<SavedGeometry>;
}

test('M6 acceptance: L room from text, attic with beams and skylight, two floors with a stair', async ({
  page,
}) => {
  test.skip(!demoPassword, 'KEYCLOAK_DEMO_PASSWORD not set (run make setup)');
  test.setTimeout(120_000);
  const problems = collectProblems(page);

  await page.goto('/');
  await expect(page.getByText('Signed in as Demo User')).toBeVisible();
  const homeName = `Attic ${Date.now()}`;
  await page.getByRole('button', { name: 'New home' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill(homeName);
  await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click();
  await page.getByRole('link', { name: homeName }).click();
  await expect(page.getByRole('toolbar', { name: 'Editor tools' })).toBeVisible();
  const homeId = /\/homes\/([0-9a-f-]+)/.exec(page.url())?.[1] ?? '';
  const plan = page.getByRole('img', { name: 'Floor plan' });

  // 1. An L-shaped living room from an Italian description: 6×5 minus a 2×2 corner = 26 m².
  await page
    .getByLabel('Describe your rooms')
    .fill('soggiorno a L 6x5, rientro 2x2 a nord-est, finestra a nord');
  await page.getByRole('button', { name: 'Add 1 room' }).click();
  await expect(plan.getByText('Soggiorno', { exact: true })).toBeVisible();
  await expect(plan.getByText('26.0 m²')).toBeVisible();

  // 2. A room of any shape drawn corner by corner (three clicks and Enter).
  await page.getByRole('radio', { name: 'Draw room' }).click();
  const box = await plan.boundingBox();
  if (!box) throw new Error('plan not laid out');
  // Points in the part of the plan not covered by the floating panels (M7 layout).
  for (const [fx, fy] of [
    [0.6, 0.4],
    [0.9, 0.4],
    [0.6, 0.7],
  ] as const) {
    await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
  }
  await page.keyboard.press('Enter');
  await expect(plan.getByText('Room 2', { exact: true })).toBeVisible();
  await page.getByRole('radio', { name: 'Select' }).click();

  // 3. A second floor with an attic: gable ceiling, rafters and a skylight.
  const floors = page.getByRole('radiogroup', { name: 'Floors' });
  await page.getByRole('button', { name: 'Add floor', exact: true }).click();
  await expect(floors.getByRole('radio', { name: 'Floor 1' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await page.getByLabel('Describe your rooms').fill('camera da letto 6x5');
  await page.getByRole('button', { name: 'Add 1 room' }).click();
  await page.getByRole('button', { name: 'Camera da letto', exact: true }).click();
  await page.getByLabel('Ceiling shape').selectOption('gable');
  await expect(page.getByLabel('Ridge height (m)')).toBeVisible();
  await expect(page.getByText(/Area with height ≥ 1[.,]50 m/)).toBeVisible();
  await page.getByRole('button', { name: 'Add beams' }).click();
  await expect(page.getByText(/\d+ beams/)).toBeVisible();
  await page.getByRole('button', { name: 'Add skylight' }).click();
  await expect(page.getByLabel('Length along the slope (m)')).toHaveValue('1.18');

  // 4. Back on the ground floor: a stair up to the attic, with its comfort figures.
  await floors.getByRole('radio').last().click();
  await page.getByRole('button', { name: 'Add stair to Floor 1' }).click();
  await expect(page.getByText(/2 risers \+ tread = [\d.,]+ cm/)).toBeVisible();

  // 5. Everything is saved as a v2 document.
  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible({
    timeout: 15_000,
  });
  const g = await savedGeometry(page, homeId);
  expect(g.schemaVersion).toBe(2);
  expect(g.floors).toHaveLength(2);
  const ground = g.floors.find((f) => f.elevation === 0);
  const attic = g.floors.find((f) => f.elevation > 0);
  expect(ground?.rooms.map((r) => r.outline.length).sort()).toEqual([3, 6]);
  expect(ground?.stairs).toHaveLength(1);
  const room = attic?.rooms[0];
  expect(room?.ceiling.preset.kind).toBe('gable');
  expect(room?.beams?.length).toBeGreaterThan(3);
  expect(room?.skylights).toHaveLength(1);
  expect(attic?.voids).toHaveLength(1);

  // 6. Reopen: same document, and the 3D view renders without errors.
  await page.reload();
  await expect(page.getByRole('toolbar', { name: 'Editor tools' })).toBeVisible();
  expect(await savedGeometry(page, homeId)).toEqual(g);
  await page.getByRole('combobox', { name: /^View/ }).selectOption('3d');
  await expect(page.locator('.scene3d canvas')).toBeVisible();
  expect(problems).toEqual([]);
});
