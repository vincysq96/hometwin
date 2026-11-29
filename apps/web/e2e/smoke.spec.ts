import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const password = process.env['KEYCLOAK_DEMO_PASSWORD'];

// These specs exercise the anonymous experience and the real login/logout flow.
test.use({ storageState: { cookies: [], origins: [] } });

function collectProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') problems.push(msg.text());
  });
  page.on('pageerror', (err) => problems.push(err.message));
  return problems;
}

async function expectNoA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .exclude('canvas')
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

test('landing page is accessible and has no console errors', async ({ page }) => {
  const problems = collectProblems(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your home, as a 3D twin');
  await expectNoA11yViolations(page);
  expect(problems).toEqual([]);
});

test('sample home renders in 3D under the production CSP', async ({ page }) => {
  const problems = collectProblems(page);
  await page.goto('/demo');
  const viewer = page.getByRole('img', { name: /3D view of a sample home/ });
  await expect(viewer).toBeVisible({ timeout: 30_000 });
  await expect(viewer.locator('canvas')).toBeVisible();
  await expectNoA11yViolations(page);
  expect(problems).toEqual([]);
});

test('sign in with Keycloak, create a home, reload, sign out', async ({ page }) => {
  test.skip(!password, 'KEYCLOAK_DEMO_PASSWORD not set (run make setup)');
  const problems = collectProblems(page);
  const homeName = `E2E home ${Date.now()}`;

  await page.goto('/');
  await page.getByRole('link', { name: 'Sign in' }).click();

  // Keycloak login page (another origin). Its stable element ids are part of the theme contract.
  await expect(page).toHaveURL(/\/realms\/hometwin\/protocol\/openid-connect\/auth/);
  await page.locator('#username').fill('demo');
  await page.locator('#password').fill(password ?? '');
  await page.locator('#kc-login').click();

  await expect(page.getByText('Signed in as Demo User')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your homes' })).toBeVisible();
  await expectNoA11yViolations(page);

  await page.getByRole('button', { name: 'New home' }).click();
  const dialog = page.getByRole('dialog', { name: 'Create a home' });
  await dialog.getByLabel('Name').fill(homeName);
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('heading', { name: homeName })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: homeName })).toBeVisible();

  // The session cookie must not be readable from JavaScript.
  expect(await page.evaluate(() => document.cookie)).not.toContain('hometwin_session');

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
  expect(problems).toEqual([]);
});
