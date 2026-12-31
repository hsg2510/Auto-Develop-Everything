import { spawnSync } from 'node:child_process';
import { beforeEach, expect, it, vi } from 'vitest';
import { installChromium } from './install.js';

vi.mock('node:child_process', () => ({ spawnSync: vi.fn() }));
const run = vi.mocked(spawnSync);
const ended = (status: number) => ({ status }) as ReturnType<typeof spawnSync>;
beforeEach(() => {
    run.mockReset();
});

it('ADE-PROJECT-20 installs the Chromium of its own Playwright and removes no other', () => {
    run.mockReturnValue(ended(0));
    installChromium();
    const [program, args, options] = run.mock.calls[0] ?? [];
    expect(program).toBe(process.execPath);
    expect(args?.[0]).toMatch(/playwright\/cli\.js$/u);
    expect(args?.slice(1)).toEqual(['install', 'chromium']);
    expect(options?.env).toMatchObject({ PLAYWRIGHT_SKIP_BROWSER_GC: '1' });
    expect(options?.env).toHaveProperty('PATH', process.env['PATH']);
});
it('ADE-PROJECT-20 tells that the installation has failed', () => {
    run.mockReturnValue(ended(1));
    expect(() => {
        installChromium();
    }).toThrow('Browser installation failed');
});
