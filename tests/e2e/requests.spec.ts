import { expect, test, type Page } from '@playwright/test';
import { startServer } from '@ade/server';
import { defaults, Lab } from '../support/lab.js';
import { watch } from './support/watch.js';

/** Explores without signing in. */
const visitor = { role: 'member', account: 'primary', policy: 'never' } as const;
const status = (page: Page) => page.locator('.meta .chip');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test('a person answers a request and ends a run from the page', async ({ page }, info) => {
    await using lab = await Lab.create();
    lab.site.archive = 'pending';
    const { agent } = lab.process();
    const server = await startServer({ agent });
    const problems = watch(page);
    try {
        const { runId } = await agent.explore({ ...defaults, login: visitor });
        await page.goto(server.entry);
        await expect(page.locator('table .chip')).toHaveText(['사용자 대기', '요청 1건']);
        await page.locator('table a').first().click();
        const request = page.locator('.request');
        await expect(request).toHaveCount(1);
        await page.screenshot({ path: info.outputPath('request.png'), fullPage: true });

        // The condition is checked on the service. An answer alone settles nothing.
        await button(page, '다시 확인').click();
        await expect(request).toHaveCount(1);
        await expect(button(page, '다시 확인')).toBeEnabled();
        lab.site.archive = 'open';
        await button(page, '다시 확인').click();
        await expect(request).toHaveCount(0);
        await expect(status(page)).toHaveText('이어서 탐색 가능');
        await button(page, '이어서 탐색').click();
        await expect(status(page)).toHaveText(/^종료/u);
        await expect(page.getByText('끝난 실행')).toBeVisible();

        // Another run waits for the same request. Ending it is final, so the page asks first.
        lab.site.archive = 'pending';
        const next = await agent.explore({ ...defaults, login: visitor });
        await page.goto(server.origin + '/#/runs/' + next.runId);
        await expect(status(page)).toHaveText('사용자 대기');
        await button(page, '탐색 끝내기').click();
        await expect(page.getByText('테스트 데이터도 지우지 않습니다')).toBeVisible();
        await button(page, '계속 두기').click();
        await expect(status(page)).toHaveText('사용자 대기');
        await button(page, '탐색 끝내기').click();
        await button(page, '끝내기').click();
        await expect(status(page)).toHaveText(/^종료/u);
        await expect(button(page, '이어서 탐색')).toHaveCount(0);
        expect(next.runId).not.toBe(runId);
        expect(problems).toEqual([]);
    } finally {
        await server.close();
    }
});

test('a comparison shows which role saw a feature', async ({ page }, info) => {
    await using lab = await Lab.create();
    const { agent } = lab.process();
    const server = await startServer({ agent });
    const problems = watch(page);
    try {
        const base = await agent.explore({ ...defaults, login: visitor });
        lab.site.privateItems = true;
        const login = { ...visitor, policy: 'auto' } as const;
        const head = await agent.explore({ ...defaults, login });
        const path = ['#/compare', head.serviceId, head.runId, base.runId].join('/');
        await page.goto(server.entry);
        await expect(page.locator('tbody tr')).toHaveCount(2);
        await page.goto(server.origin + '/' + path);
        const rows = page.locator('tbody tr');
        await expect(rows).toHaveText([/^guest두 실행 모두 탐색/u, /^member이번 실행만 탐색/u]);
        await expect(page.getByText('두 실행이 탐색한 역할이 다릅니다.')).toBeVisible();
        await button(page, 'member').click();
        for (const name of ['새로 확인', '달라짐', '그대로', '판단 보류'])
            await page.getByRole('button', { name: new RegExp('^' + name, 'u') }).click();
        await page.screenshot({ path: info.outputPath('roles.png'), fullPage: true });
        expect(problems).toEqual([]);
    } finally {
        await server.close();
    }
});
