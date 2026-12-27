import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { test, expect } from '@playwright/test';

test('CODE-MAP-03 portable map links specs, source and tests at mobile width', async ({ page }) => {
    const cwd = await mkdtemp(path.join(os.tmpdir(), 'map project-'));
    try {
        const name = 'example-'.repeat(10) + 'demo.ts';
        await mkdir(path.join(cwd, 'docs/specs'), { recursive: true });
        await writeFile(path.join(cwd, name), 'export const demo=1;');
        await writeFile(path.join(cwd, 'demo.test.ts'), "it('DEMO-01',()=>{});");
        await writeFile(
            path.join(cwd, 'docs/specs/demo.md'),
            `---
id: DEMO
title: 첫 화면
status: ready
roles: [guest]
code: [${name}]
---

## 목적

초깃값을 확인한다.

## 인수 조건

### DEMO-01 초깃값

- 검증: unit
- 위험: 보통
- 조작: 값을 읽는다.
- 기대: 값이 1이다.
`
        );
        execFileSync(process.execPath, [path.resolve('apps/cli/dist/index.js'), 'code-map'], {
            cwd,
        });
        await page.setViewportSize({ width: 360, height: 640 });
        await page.goto(pathToFileURL(path.join(cwd, 'docs/code-map.html')).href);
        await page.getByRole('link', { name: '첫 화면' }).click();
        await expect(page).toHaveURL(/#DEMO$/u);
        await expect(page.locator('article header a')).toHaveAttribute(
            'href',
            '../docs/specs/demo.md'
        );
        await expect(page.getByText(name)).toHaveAttribute('href', '../' + name);
        await expect(page.getByText('demo.test.ts:1')).toHaveAttribute('href', '../demo.test.ts');
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
            360
        );
    } finally {
        await rm(cwd, { recursive: true, force: true });
    }
});
