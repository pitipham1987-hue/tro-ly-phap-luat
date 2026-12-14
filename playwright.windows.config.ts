import { defineConfig } from '@playwright/test';
export default defineConfig({ testDir: 'tests/windows', timeout: 120_000, workers: 1, outputDir: 'test-results/artifacts-windows' });
