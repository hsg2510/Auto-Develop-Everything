import { test, expect } from '@playwright/test';
import { startMuseum } from '@ade/fixture-web';
import { createAgent } from '@ade/bootstrap';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

test('offline HTML supports search, graph traversal, filters and local evidence on desktop and mobile', async ({
    page,
}) => {
    const site = await startMuseum();
    const root = await mkdtemp(path.join(tmpdir(), 'ade-report-'));
    const agent = createAgent({ root });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (request) => {
        if (request.url().startsWith('http')) errors.push('non-local request');
    });
    try {
        const result = await agent.explore({
            url: site.url,
            profile: 'test',
            maxActions: 3,
            allowLocal: true,
            screenshots: true,
        });
        const html = result.files.find((file) => file.endsWith('index.html'));
        if (html === undefined) throw new Error('No HTML');
        await page.context().setOffline(true);
        await page.goto(pathToFileURL(html).href);
        const search = page.getByRole('searchbox');
        await search.fill('전시 둘러보기');
        await expect(page.locator('.entry')).toHaveCount(1);
        await page.locator('.entry').click();
        await expect(page.locator('article h2')).toContainText('전시 둘러보기');
        await search.clear();
        await page.getByRole('combobox').selectOption('Verified');
        await expect(page.locator('.entry')).toHaveCount(0);
        await page.getByRole('combobox').selectOption('Observed');
        await expect(page.locator('.entry').first()).toBeVisible();
        for (const tab of ['graph', 'states']) {
            await page.locator('[data-tab=' + tab + ']').click();
            const heading = page.locator('article h2').first();
            const before = await heading.textContent();
            await page.locator('.nodes button').first().click();
            await expect(heading).not.toHaveText(before ?? '');
        }
        await page.setViewportSize({ width: 390, height: 844 });
        for (const tab of ['tree', 'graph', 'states', 'pending', 'actions', 'evidence']) {
            await page.locator('[data-tab=' + tab + ']').click();
            const width = await page.evaluate(() => document.documentElement.scrollWidth);
            expect(width).toBeLessThanOrEqual(390);
        }
        const image = page.locator('img').first();
        await image.scrollIntoViewIfNeeded();
        await expect
            .poll(() => image.evaluate((e) => e instanceof HTMLImageElement && e.naturalWidth > 0))
            .toBe(true);
        expect(errors).toEqual([]);
    } finally {
        agent.close();
        await site.close();
        await rm(root, { recursive: true, force: true });
    }
});
