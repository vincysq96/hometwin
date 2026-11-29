import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { collectProblems, demoPassword, expectNoA11yViolations } from './helpers';

const fixture = (i: number) =>
  fileURLToPath(new URL(`./fixtures/room-photos/wall-${i}.jpg`, import.meta.url));
const TRUTH = { width: 6.121, depth: 3.172 };

test('M2: photos + one measurement → proposed room → corrected → added to the plan', async ({
  page,
}) => {
  test.skip(!demoPassword, 'KEYCLOAK_DEMO_PASSWORD not set (run make setup)');
  test.setTimeout(180_000);
  const problems = collectProblems(page);

  await page.goto('/');
  const homeName = `Photos ${Date.now()}`;
  await page.getByRole('button', { name: 'New home' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill(homeName);
  await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click();
  await page.getByRole('link', { name: homeName }).click();

  const panel = page.getByRole('region', { name: 'Room from photos' });
  await panel.getByLabel('Room and known measurements').fill('soggiorno, altezza 2,45');
  for (let i = 0; i < 4; i++) {
    await panel.getByLabel(`Photo ${i + 1}`, { exact: true }).setInputFiles(fixture(i));
    await expect(panel.getByRole('img', { name: `Photo ${i + 1}` })).toBeVisible();
  }
  await expectNoA11yViolations(page, ['.editor-center']);
  // Room size only (these fixtures were captured turning left, before the M3 capture guide).
  await panel.getByLabel(/Also look for furniture/).uncheck();
  await panel.getByRole('button', { name: 'Estimate room' }).click();

  // Real worker, real model (CPU): four photos take a few seconds.
  const proposal = panel.getByRole('region', { name: 'Proposal: Soggiorno' });
  await expect(proposal).toBeVisible({ timeout: 120_000 });
  await expect(proposal).toContainText('from your text');
  const width = Number(await proposal.getByLabel('Width (m)').inputValue());
  const depth = Number(await proposal.getByLabel('Depth (m)').inputValue());
  test.info().annotations.push({
    type: 'proposal',
    description: `${width} x ${depth} m (truth ${TRUTH.width} x ${TRUTH.depth})`,
  });
  // Sanity bound only; accuracy is measured by `make eval-synthetic`, not by e2e.
  expect(Math.abs(width - TRUTH.width) / TRUTH.width).toBeLessThan(0.5);
  expect(Math.abs(depth - TRUTH.depth) / TRUTH.depth).toBeLessThan(0.5);

  // The user corrects one value before accepting.
  const widthField = proposal.getByLabel('Width (m)');
  await widthField.fill('6,1');
  await widthField.press('Enter');
  await proposal.getByRole('button', { name: 'Add to plan' }).click();
  await expect(panel.getByText(/Added to the plan/)).toBeVisible();
  await expect(
    page.getByRole('img', { name: 'Floor plan' }).getByText('Soggiorno', { exact: true }),
  ).toBeVisible();
  expect(problems).toEqual([]);
});
