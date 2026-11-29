import { expect, test, type Locator, type Page } from '@playwright/test';
import { demoPassword, expectNoA11yViolations } from './helpers';

/**
 * Accessibility audit (M5): axe (WCAG 2.0–2.2 A/AA) on every page and on open dialogs, in light
 * and dark colour schemes, plus a keyboard-only run of a main flow. Canvases are excluded (WebGL
 * has no DOM; each 3D view carries a role="img" label instead).
 */

async function tabTo(page: Page, target: Locator, max = 250): Promise<void> {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab');
    if (await target.evaluate((el) => el === document.activeElement)) return;
  }
  throw new Error(`could not reach ${target.toString()} with Tab`);
}

async function newHome(page: Page, name: string): Promise<string> {
  await page.goto('/');
  await page.getByRole('button', { name: 'New home' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill(name);
  await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click();
  await page.getByRole('link', { name }).click();
  await expect(page.getByRole('toolbar', { name: 'Editor tools' })).toBeVisible();
  return /\/homes\/([0-9a-f-]+)/.exec(page.url())?.[1] ?? '';
}

for (const scheme of ['light', 'dark'] as const) {
  test(`axe: every page and dialog, ${scheme} scheme`, async ({ page }) => {
    test.skip(!demoPassword, 'KEYCLOAK_DEMO_PASSWORD not set (run make setup)');
    test.setTimeout(120_000);
    await page.emulateMedia({ colorScheme: scheme });

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Your homes' })).toBeVisible();
    await expectNoA11yViolations(page);
    await page.getByRole('button', { name: 'New home' }).click();
    await expectNoA11yViolations(page);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Delete my account' }).click();
    await expect(page.getByRole('dialog', { name: 'Delete your account?' })).toBeVisible();
    await expectNoA11yViolations(page);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0); // nothing deleted

    const homeId = await newHome(page, `A11y ${scheme} ${Date.now()}`);
    await page.getByLabel('Describe your rooms').fill('soggiorno 5x4, porta a est\nbagno 2x2');
    await page.getByRole('button', { name: 'Add 2 rooms' }).click();
    await page.getByRole('button', { name: 'Soggiorno', exact: true }).click();
    await page.getByLabel('Search').fill('sofa');
    await page.getByRole('button', { name: 'Add Leather sofa' }).click();
    await expect(page.getByRole('heading', { name: /Furniture: Leather sofa/ })).toBeVisible();
    await expectNoA11yViolations(page); // editor: toolbar, all panels, plan, properties

    await page.getByRole('button', { name: 'Compare and export' }).click();
    await expect(page.getByRole('heading', { name: 'Compare variants' })).toBeVisible();
    await expectNoA11yViolations(page);

    await page.goto('/demo');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectNoA11yViolations(page);

    await page.goto(`/homes/${homeId}/missing-page/x`);
    await expectNoA11yViolations(page);
  });
}

test('keyboard only: create a home, describe rooms, apply a style', async ({ page }) => {
  test.skip(!demoPassword, 'KEYCLOAK_DEMO_PASSWORD not set (run make setup)');
  test.setTimeout(120_000);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Your homes' })).toBeVisible();

  // New home dialog: open, type, submit, all from the keyboard; focus returns to the trigger.
  const trigger = page.getByRole('button', { name: 'New home' });
  await tabTo(page, trigger);
  await page.keyboard.press('Enter');
  const name = `Keyboard ${Date.now()}`;
  await expect(page.getByRole('dialog').getByLabel('Name')).toBeFocused();
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Open the home.
  const link = page.getByRole('link', { name });
  await tabTo(page, link);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('toolbar', { name: 'Editor tools' })).toBeVisible();

  // Describe rooms and add them.
  const describe = page.getByLabel('Describe your rooms');
  await tabTo(page, describe);
  await page.keyboard.type('studio 4x3');
  const add = page.getByRole('button', { name: 'Add 1 room' });
  await tabTo(page, add);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('img', { name: 'Floor plan' }).getByText('Studio')).toBeVisible();

  // Apply a style with the keyboard: select, then the Apply button.
  const styles = page.getByRole('region', { name: 'Styles' });
  const select = styles.getByLabel('Style', { exact: true });
  await tabTo(page, select);
  await select.selectOption('japandi'); // native select: arrow keys change it; selectOption = same event
  const apply = styles.getByRole('button', { name: 'Apply Japandi' });
  await tabTo(page, apply);
  // The focused control must show a visible focus indicator (WCAG 2.4.7 / 2.4.11).
  const outline = await apply.evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(outline).not.toBe('none');
  await page.keyboard.press('Enter');
  await expect(styles.getByText('Current style: Japandi')).toBeVisible();

  // Undo from the keyboard.
  await page.locator('body').focus();
  await page.keyboard.press('Control+z');
  await expect(styles.getByText('No style applied yet.')).toBeVisible();
});

test('reflow at 400 % zoom (320 CSS px wide) on the home list, and page language', async ({
  page,
}) => {
  test.skip(!demoPassword, 'KEYCLOAK_DEMO_PASSWORD not set (run make setup)');
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Your homes' })).toBeVisible();
  // WCAG 1.4.10: no horizontal scrolling for text content at 320 CSS px.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const del = page.getByRole('button', { name: 'Delete my account' });
  await del.scrollIntoViewIfNeeded();
  const box = await del.boundingBox();
  expect(box && box.x >= 0 && box.x + box.width <= 320).toBe(true); // fits without side-scrolling
  expect(await page.evaluate(() => document.documentElement.lang)).toMatch(/^(en|it)/);
});
