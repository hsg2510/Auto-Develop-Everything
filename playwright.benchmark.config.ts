import { defineConfig } from '@playwright/test';
// Measures full explorations. They take minutes, so `pnpm e2e` leaves them out.
export default defineConfig({
    testDir: './tests/benchmark',
    workers: 1,
    timeout: 1_200_000,
    reporter: 'list',
    use: { browserName: 'chromium' },
});
