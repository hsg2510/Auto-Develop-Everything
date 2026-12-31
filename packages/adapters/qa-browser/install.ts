import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';

/**
 * Downloads the Chromium that belongs to the Playwright of this package. Others stay, because another
 * version of ADE may still need them.
 */
export function installChromium(withDeps = false): void {
    if (withDeps && process.platform !== 'linux') throw new Error('Linux dependencies only');
    const options = withDeps ? ['--with-deps'] : [];
    const about = createRequire(import.meta.url).resolve('playwright/package.json');
    const cli = path.join(path.dirname(about), 'cli.js');
    const { status } = spawnSync(process.execPath, [cli, 'install', ...options, 'chromium'], {
        env: { ...process.env, PLAYWRIGHT_SKIP_BROWSER_GC: '1' },
        stdio: ['ignore', 2, 2],
    });
    if (status !== 0) throw new Error('Browser installation failed');
}
