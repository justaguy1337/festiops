import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  use: { channel: process.env.FESTIOPS_TEST_BROWSER || 'chrome' },
});
