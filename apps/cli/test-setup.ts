import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { existing, InitError, type Change } from './init-files.js';

import { suiteConfig } from './quality-render.js';
import type { Layout } from './quality-layout.js';
import type { QualityState } from './quality-state.js';

export const runners = { vitest: '4.1.12', '@playwright/test': '1.66.1' };

export function testScripts(manager: string, manual: boolean): Record<string, string> {
    return {
        test: manager + ' run test:unit',
        'test:unit': manual ? 'vitest run --exclude "**/e2e/**"' : 'vitest run',
        e2e: manager + ' run test:e2e',
        'test:e2e': 'playwright test',
    };
}

function resource(name: string): string {
    return fs.readFileSync(new URL('./workflow/quality/' + name + '.txt', import.meta.url), 'utf8');
}

function useConfig(
    runner: string,
    file: string,
    state: QualityState
): 'vite' | 'managed' | 'custom' {
    const names = fs.readdirSync('.');
    const other = names.find((name) => name.startsWith(runner + '.config.') && name !== file);
    if (other !== undefined) {
        state.manual.add(other);
        return 'custom';
    }
    if (state.userFile(file) !== undefined) return 'custom';
    const vite = names.find((name) => name.startsWith('vite.config.'));
    if (runner === 'vitest' && vite !== undefined && !names.includes(file)) {
        state.manual.add(vite);
        return 'vite';
    }
    return 'managed';
}

export function testFiles(
    typescript: boolean,
    layout: Layout,
    state: QualityState,
    samples: boolean
): Change[] {
    const changes: Change[] = [];
    const extension = typescript ? '.ts' : '.mjs';
    function suite(runner: string, sample: string, example: string): void {
        const prefix = runner + '.config';
        const standard = runner === 'vitest' && typescript ? '.mts' : extension;
        const file = prefix + (state.owns(prefix + '.mjs') ? '.mjs' : standard);
        const config = useConfig(runner, file, state);
        if (config === 'custom') return;
        const test = sample + extension;
        if (samples && existing(test) === undefined)
            changes.push({ file: test, text: resource(example), action: 'created' });
        if (config === 'managed')
            changes.push({ file, text: suiteConfig(resource(runner), layout), action: 'created' });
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
