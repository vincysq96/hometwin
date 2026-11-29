import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { collectProblems, demoPassword, expectNoA11yViolations } from './helpers';

// Synthetic CC0 room from the M3 furniture dataset (held-out split), photos taken turning right
// as the capture guide asks. Ground truth in fixtures/furnished-room/README.md.
const fixture = (i: number) =>
  fileURLToPath(new URL(`./fixtures/furnished-room/wall-${i}.jpg`, import.meta.url));

test('M3: photos → room and furniture proposals → user picks pieces → added in one step', async ({
  page,
}) => {
  test.skip(!demoPassword, 'KEYCLOAK_DEMO_PASSWORD not set (run make setup)');
  test.setTimeout(300_000);
  const problems = collectProblems(page);

  await page.goto('/');
  const homeName = `Furniture ${Date.now()}`;
  await page.getByRole('button', { name: 'New home' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill(homeName);
  await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click();
  await page.getByRole('link', { name: homeName }).click();

  const panel = page.getByRole('region', { name: 'Room from photos' });
  await panel.getByLabel('Room and known measurements').fill('soggiorno, altezza 3,04');
  for (let i = 0; i < 4; i++) {
    await panel.getByLabel(`Photo ${i + 1}`, { exact: true }).setInputFiles(fixture(i));
    await expect(panel.getByRole('img', { name: `Photo ${i + 1}` })).toBeVisible();
  }
  await expect(panel.getByLabel(/Also look for furniture/)).toBeChecked();
  await panel.getByRole('button', { name: 'Estimate room' }).click();

  // Real worker: depth + detector on CPU (≈ 10 s per photo, plus loading the detector once).
  const proposal = panel.getByRole('region', { name: /^Proposal:/ });
  await expect(proposal).toBeVisible({ timeout: 240_000 });
  const found = proposal.getByRole('group', { name: /found: tick the ones to add/ });
  await expect(found).toBeVisible();
  await expectNoA11yViolations(page, ['.editor-center']);
  const shot = test.info().outputPath('proposal.png');
  await proposal.screenshot({ path: shot });
  await test.info().attach('proposal', { path: shot, contentType: 'image/png' });

  const boxes = found.getByRole('checkbox');
  const n = await boxes.count();
  expect(n).toBeGreaterThan(0);
  // The user ticks every piece that has a catalogue model, then accepts.
  for (let i = 0; i < n; i++) {
    const box = boxes.nth(i);
    if (await box.isEnabled()) await box.check();
  }
  const ticked = await found.getByRole('checkbox', { checked: true }).count();
  test.info().annotations.push({ type: 'furniture', description: `${n} found, ${ticked} added` });
  await proposal.getByRole('button', { name: 'Add to plan' }).click();
  await expect(panel.getByText(/Added to the plan/)).toBeVisible();

  // Room and pieces arrive as one undo step.
  const plan = page.getByRole('img', { name: 'Floor plan' });
  await expect(plan.locator('[data-testid^="furniture-"]')).toHaveCount(ticked);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(plan.locator('[data-testid^="furniture-"]')).toHaveCount(0);
  expect(problems).toEqual([]);
});
