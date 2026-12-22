import { defineConfig } from '@playwright/test';
export default defineConfig({
    testDir: './tests/e2e',
    // Files run side by side. Tests inside one file share the machine one after the other.
    workers: 2,
    timeout: 650_000,
    reporter: 'list',
    use: { browserName: 'chromium' },
});
