import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { existing, InitError, type Change } from './init-files.js';

export const runners = { vitest: '4.1.12', '@playwright/test': '1.66.1' };

export function testScripts(manager: string): Record<string, string> {
    return {
        test: manager + ' run test:unit',
        'test:unit': 'vitest run --exclude "**/e2e/**"',
        e2e: manager + ' run test:e2e',
        'test:e2e': 'playwright test',
    };
}

export function testFiles(typescript: boolean): Change[] {
    const names = fs.readdirSync('.');
    const changes: Change[] = [];
    const extension = typescript ? '.ts' : '.mjs';
    function resource(name: string): string {
        return fs.readFileSync(
            new URL('./workflow/quality/' + name + '.txt', import.meta.url),
            'utf8'
        );
    }
    function suite(runner: string, sample: string, example: string): void {
        const prefix = runner + '.config';
        const configName = prefix + (runner === 'vitest' && typescript ? '.mts' : extension);
        const config = names.find((name) => name.startsWith(prefix + '.'));
        const file = sample + extension;
        const before = existing(file);
        const text = resource(runner);
        // Recover a missing example only for our own config, never for a custom testDir.
        if (config !== undefined && (config !== configName || existing(config) !== text)) return;
        if (before === undefined)
            changes.push({ file, text: resource(example), action: 'created' });
        const vite = runner === 'vitest' && names.some((name) => name.startsWith('vite.config.'));
        if (config === undefined && !vite)
            changes.push({ file: configName, text, action: 'created' });
    }
    suite('vitest', 'tests/unit/ade.test', 'unit');
    suite('playwright', 'tests/e2e/ade.spec', 'browser');
    return changes;
}

export function installChromium(): void {
    // Resolve the consumer's runner even when ADE ships a different Playwright version.
    const project = createRequire(path.resolve('package.json'));
    try {
        const cli = project.resolve('@playwright/test/cli');
        const result = spawnSync(process.execPath, [cli, 'install', 'chromium'], {
            env: { ...process.env, PLAYWRIGHT_SKIP_BROWSER_GC: '1' },
            stdio: ['ignore', 2, 2],
        });
        if (result.status === 0) return;
        throw result.error ?? new Error('Playwright install failed');
    } catch (error) {
        throw new InitError(
            'Chromium 설치 실패. 프로젝트의 @playwright/test와 네트워크를 확인하고 ade init을 다시 실행하세요. 브라우저 설치를 미루려면 --skip-browser를 사용하세요.',
            { cause: error }
        );
    }
}
