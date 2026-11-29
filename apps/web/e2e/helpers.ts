import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page } from '@playwright/test';

export const demoPassword = process.env['KEYCLOAK_DEMO_PASSWORD'];
/** Session of the demo user created by auth.setup.ts (git-ignored test output). */
export const STORAGE_STATE = 'test-results/.auth/demo.json';

export function collectProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') problems.push(msg.text());
  });
  page.on('pageerror', (err) => problems.push(err.message));
  return problems;
}

export async function expectNoA11yViolations(page: Page, exclude: string[] = []) {
  let builder = new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .exclude('canvas');
  for (const sel of exclude) builder = builder.exclude(sel);
  const results = await builder.analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
}

/** Signs in through the real Keycloak login page with the dev realm's demo user. */
export async function signIn(page: Page) {
  await page.goto('/');
  await page.getByRole('link', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/realms\/hometwin\/protocol\/openid-connect\/auth/);
  await page.locator('#username').fill('demo');
  await page.locator('#password').fill(demoPassword ?? '');
  await page.locator('#kc-login').click();
  await expect(page.getByText('Signed in as Demo User')).toBeVisible();
}

/**
 * Uploads one photo into a slot of the "Room from photos" panel and waits for its thumbnail. If the
 * upload fails, fails with the message the page shows (much more useful in CI than a timeout).
 */
export async function uploadPhoto(panel: Locator, slot: number, file: string) {
  await panel.getByLabel(`Photo ${slot}`, { exact: true }).setInputFiles(file);
  const thumb = panel.getByRole('img', { name: `Photo ${slot}` });
  const alert = panel.getByRole('alert');
  await expect(thumb.or(alert).first()).toBeVisible({ timeout: 30_000 });
  if (await alert.isVisible()) {
    throw new Error(`Upload of photo ${slot} failed: ${await alert.innerText()}`);
  }
}
