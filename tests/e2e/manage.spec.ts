import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { startMuseum, type Fixture } from '@ade/fixture-web';
import { watch } from './support/watch.js';

const entry = fileURLToPath(new URL('../../apps/cli/dist/index.js', import.meta.url));

/** Waits for the end of a process that is still running. */
function ended(child: ChildProcess): Promise<number | null> {
    return new Promise((resolve) => child.once('close', resolve));
}
function firstLine(stream: Readable): Promise<string> {
    return new Promise((resolve) => stream.setEncoding('utf8').once('data', resolve));
}

/** A sample service and a data directory that several `ade` processes use in turn. */
class Station {
    readonly #running = new Set<ChildProcess>();
    private constructor(
        readonly site: Fixture,
        readonly root: string
    ) {}
    static async open(): Promise<Station> {
        const root = await mkdtemp(path.join(tmpdir(), 'ade-manage-'));
        return new Station(await startMuseum(), root);
    }
    async [Symbol.asyncDispose](): Promise<void> {
        for (const child of this.#running) child.kill('SIGKILL');
        await this.site.close();
        await rm(this.root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
    launch(...args: readonly string[]) {
        const child = spawn(process.execPath, [entry, '--data-dir', this.root, ...args], {
            cwd: this.root,
            stdio: ['ignore', 'pipe', 'inherit'],
        });
        this.#running.add(child);
        child.once('close', () => this.#running.delete(child));
        return child;
    }
    /** Returns the address that the user would open, and a way to press Ctrl+C. */
    async serve(): Promise<{ url: string; stop: () => Promise<number | null> }> {
        const child = this.launch('serve');
        const line: unknown = JSON.parse(await firstLine(child.stdout));
        const known = typeof line === 'object' && line !== null && 'url' in line;
        if (!known || typeof line.url !== 'string') throw new Error('No address');
        const { url } = line;
        const stop = () => {
            const code = ended(child);
            child.kill('SIGINT');
            return code;
        };
        return { url, stop };
    }
}
async function numberOf(page: Page, name: string): Promise<number> {
    const tile = page.locator('.metrics > div').filter({ hasText: name }).locator('b');
    const text = await tile.first().textContent();
    return Number(text?.replaceAll(',', ''));
}
const status = (page: Page) => page.locator('.meta .chip');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test('a run is started, paused, followed after a lost connection and resumed from the page', async ({
    page,
    context,
}, info) => {
    await using station = await Station.open();
    const problems = watch(page);
    const first = await station.serve();
    await page.goto(first.url);
    await expect(page.getByText('아직 실행이 없습니다')).toBeVisible();
    // The right to use the server does not stay in the address or in a link.
    expect(page.url()).not.toContain('token');

    await page.getByLabel('탐색할 서비스 주소').fill(station.site.url);
    await button(page, '탐색 시작').click();
    await expect(page.getByText('내부 주소는')).toBeVisible();
    // The refusal above is the only failed request that this test expects.
    await expect.poll(() => problems.splice(0)).toEqual([expect.stringContaining('400')]);
    await page.getByText('탐색 조건').click();
    await page.getByLabel('내 컴퓨터의 서비스입니다').check();
    await button(page, '탐색 시작').click();

    await expect(status(page)).toHaveText('탐색 중');
    await expect(page.getByText('실시간으로 갱신 중')).toBeVisible();
    await expect.poll(async () => numberOf(page, '행동')).toBeGreaterThan(5);
    await button(page, '일시정지').click();
    await expect(status(page)).toHaveText('일시정지', { timeout: 20_000 });
    const paused = await numberOf(page, '행동');
    await button(page, '이어서 탐색').click();
    await expect(status(page)).toHaveText('탐색 중');
    await expect.poll(async () => numberOf(page, '행동')).toBeGreaterThan(paused);

    // The server ends with the terminal. It leaves the run in a state that can be resumed.
    expect(await first.stop()).toBe(0);
    await expect(page.getByText('연결이 끊겨 다시 연결하는 중')).toBeVisible();
    const second = await station.serve();
    await page.goto(second.url);
    await expect(page.locator('table .chip')).toHaveText('일시정지');
    await page.locator('table a').first().click();
    await button(page, '이어서 탐색').click();
    await expect(status(page)).toHaveText('탐색 중');

    // The same server is out of reach for a while. The page catches up by itself.
    await context.setOffline(true);
    const before = await numberOf(page, '행동');
    await page.waitForTimeout(2500);
    await context.setOffline(false);
    await expect
        .poll(async () => numberOf(page, '행동'), { timeout: 15_000 })
        .toBeGreaterThan(before);

    await expect(status(page)).toHaveText(/^종료/u, { timeout: 120_000 });
    await expect(page.getByText('끝난 실행')).toBeVisible();
    await expect(button(page, '일시정지')).toHaveCount(0);
    // This is the first run of the service, so there is nothing to compare it with.
    await expect(page.getByRole('link', { name: '비교' })).toHaveCount(0);
    await page.screenshot({ path: info.outputPath('run.png'), fullPage: true });

    const list = page.locator('.entry');
    const total = await list.count();
    expect(total).toBe(await numberOf(page, '기능'));
    await page.getByLabel('기능 찾기').fill('전시 둘러보기');
    await expect(list.first()).toContainText('전시 둘러보기');
    expect(await list.count()).toBeLessThan(total);
    await expect(page.locator('article h2')).toHaveText('전시 둘러보기');

    await page.getByRole('button', { name: '화면 지도' }).click();
    const pages = page.locator('.page');
    expect(await pages.count()).toBeGreaterThan(5);
    await pages.filter({ hasText: '/gallery' }).click();
    const picture = page.locator('.page-detail img').first();
    await expect(picture).toBeVisible();
    expect(await picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(
        300
    );
    await page.locator('.page-detail').scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath('map.png'), fullPage: true });

    await page.getByRole('button', { name: '진행 기록' }).click();
    await expect(page.getByRole('heading', { name: '최근 행동' })).toBeVisible();
    await page.getByRole('button', { name: '남긴 항목' }).click();
    await expect(page.locator('details.row').first()).toBeVisible();

    const saving = page.waitForEvent('download');
    await button(page, '보고서 저장').click();
    const saved = await saving;
    expect(saved.suggestedFilename()).toMatch(/^run-.*\.html$/u);
    expect(await readFile(await saved.path(), 'utf8')).toContain('전시 둘러보기');

    for (const width of [390, 820]) {
        await page.setViewportSize({ width, height: 844 });
        for (const tab of ['기능', '화면 지도', '진행 기록', '남긴 항목']) {
            await page.getByRole('button', { name: new RegExp('^' + tab, 'u') }).click();
            const overflow = await page.evaluate(
                () => document.documentElement.scrollWidth - document.documentElement.clientWidth
            );
            expect(overflow, `${tab} at ${String(width)}`).toBeLessThanOrEqual(0);
            await page.screenshot({ path: info.outputPath(`${String(width)} ${tab}.png`) });
        }
    }
    expect(problems).toEqual([]);
    expect(station.site.violations()).toEqual([]);
    expect(await second.stop()).toBe(0);
});

test('a later run is compared with an earlier one from the page', async ({ page }, info) => {
    await using station = await Station.open();
    const problems = watch(page);
    const limits = ['--allow-local', '--no-ai', '--max-actions', '25'];
    expect(await ended(station.launch('explore', station.site.url, ...limits))).toBe(0);
    const server = await station.serve();
    await page.goto(server.url);
    await page.getByLabel('탐색할 서비스 주소').fill(station.site.url);
    await page.getByText('탐색 조건').click();
    await page.getByLabel('내 컴퓨터의 서비스입니다').check();
    await page.getByLabel('실행에서 확인한 기능은').check();
    await button(page, '탐색 시작').click();
    await expect(status(page)).toHaveText(/^종료/u, { timeout: 120_000 });
    await page.getByRole('link', { name: '기준 실행과 비교' }).click();

    await expect(page.getByText('이전 실행이 모두 보기 전에 끝났습니다.')).toBeVisible();
    await expect(page.getByText('이전에 확인한 기능을 일부만 다시 실행했습니다.')).toBeVisible();
    await expect(page.locator('tbody tr')).toHaveText(/^guest두 실행 모두 탐색/u);
    // Nothing in the sample service has changed, so nothing may be shown as changed or lost.
    for (const name of ['달라짐', '이번에 못 봄']) {
        const choice = page.getByRole('button', { name: new RegExp('^' + name, 'u') });
        await expect(choice).toHaveText(name + '0');
    }
    await page.getByRole('button', { name: /^새로 확인/u }).click();
    await expect(page.locator('.change').first()).toContainText('이번에만');
    await expect(page.locator('.change').first()).toContainText('이전 실행이 모두 보기 전에 끝남');
    await page.getByRole('button', { name: 'guest', exact: true }).click();
    await expect(page.locator('.change').first()).toBeVisible();
    await page.screenshot({ path: info.outputPath('comparison.png'), fullPage: true });

    // The other order is allowed, but the reader is told what limits it.
    await page.getByRole('link', { name: 'Feature Map Agent' }).click();
    await expect(page.locator('tbody tr')).toHaveCount(2);
    await expect(page.getByRole('link', { name: '이전 실행과 비교' })).toHaveCount(1);
    expect(problems).toEqual([]);
    expect(station.site.violations()).toEqual([]);
    expect(await server.stop()).toBe(0);
});
