import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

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
