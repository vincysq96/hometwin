import { defineConfig } from 'vitest/config';

/** Opt-in evaluation on the synthetic sketch dataset (not part of the unit test run). */
export default defineConfig({
  test: { include: ['eval/**/*.eval.ts'], testTimeout: 600_000 },
});
