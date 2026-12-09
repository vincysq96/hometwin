import { test as setup } from '@playwright/test';
import { demoPassword, signIn, STORAGE_STATE } from './helpers';

// Signs in once per run and stores the session cookie for the authenticated specs. Logging in for
// every test would (correctly) trip Keycloak's brute-force protection.
setup('authenticate as the demo user', async ({ page }) => {
  setup.skip(!demoPassword, 'KEYCLOAK_DEMO_PASSWORD not set (run make setup)');
  await signIn(page);
  // The first-run tour (M7) has its own unit tests; the specs start as a returning user.
  await page.evaluate(() => {
    localStorage.setItem('hometwin.tour', 'done');
  });
  await page.context().storageState({ path: STORAGE_STATE });
});
