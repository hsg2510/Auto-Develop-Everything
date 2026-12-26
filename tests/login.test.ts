import { once } from 'node:events';
import { readFile, readdir } from 'node:fs/promises';
import { createServer } from 'node:net';
import path from 'node:path';
import { chromium, type Browser, type Page } from '@playwright/test';
import { expect, it, vi } from 'vitest';
import type { ReportView } from '@ade/contracts';
import { PlaywrightRuntime } from '@ade/playwright-adapter';
import { Lab } from './support/lab.js';
import { startSchool } from './support/school.js';

async function freePort(): Promise<number> {
    const socket = createServer().listen(0, '127.0.0.1');
    await once(socket, 'listening');
    const address = socket.address();
    socket.close();
    if (address === null || typeof address === 'string') throw new Error('No port');
    return address.port;
}
/** A login window that a separate controller, standing in for the user, can reach. */
async function operated() {
    const port = await freePort();
    const opened: Browser[] = [];
    const launchWindow = async () => {
        const window = await chromium.launch({
            args: [`--remote-debugging-port=${String(port)}`],
        });
        opened.push(window);
        return window;
    };
    const user = async (): Promise<Page> => {
        await vi.waitFor(
            () => {
                expect(opened).not.toEqual([]);
            },
            { timeout: 30_000 }
        );
        const controller = await chromium.connectOverCDP(`http://127.0.0.1:${String(port)}`);
        opened.push(controller);
        return vi.waitFor(
            () => {
                const pages = controller.contexts().flatMap((context) => context.pages());
                const page = pages.find((item) => item.url().endsWith('/login'));
                if (!page) throw new Error('Window not ready');
                return page;
            },
            { timeout: 10_000, interval: 50 }
        );
    };
    const close = async () => {
        // The window is gone after a login, but its process may still be ending.
        const left = opened.filter((browser) => browser.isConnected());
        await Promise.all(left.map((browser) => browser.close().catch(() => null)));
    };
    return { launchWindow, user, close };
}
/** What a visitor or a member has used. */
function used(view: ReportView, role?: string): readonly (string | undefined)[] {
    const actions = view.states.flatMap(({ observation }) => observation.actions);
    const names = new Map(actions.map(({ id, name }) => [id, name]));
    return view.attempts
        .filter((attempt) => attempt.role === role && attempt.status === 'Observed')
        .map(({ actionId }) => names.get(actionId));
}

it('opens a login window for a website that only offers a login and explores on as a member', async () => {
    await using lab = await Lab.create();
    const school = await startSchool();
    const { launchWindow, user, close } = await operated();
    const runtime = new PlaywrightRuntime({
        root: lab.root,
        launchWindow,
        lockFile: path.join(lab.root, 'window.lock'),
    });
    try {
        const process = lab.process({ runtime });
        const running = process.explore({
            url: school.origin + '/',
            environment: 'production',
            isolated: false,
            allow: [],
            allowLocal: true,
            mode: 'interactive',
            login: undefined,
            maxActions: 80,
        });
        const page = await user();
        await page.getByRole('link', { name: '간편 로그인으로 계속' }).click();
        await page.getByLabel('아이디').fill('typed-name');
        await page.getByLabel('비밀번호').fill('typed-secret');
        await page.getByRole('button', { name: '계속' }).click();
        const receipt = await running;
        expect(receipt).toMatchObject({ status: 'Finished', openRequests: 0 });
        const view = process.view(receipt);
        expect(school.visitors).toEqual(['typed-name']);
        expect(school.writes).toEqual([]);
        expect(view.autonomy?.sessions).toMatchObject([
            { status: 'Valid', method: 'user', signals: ['start-page-open', 'login-offer-gone'] },
        ]);
        expect(used(view)).toEqual(expect.arrayContaining(['수업', '시간표']));
        expect(used(view)).not.toContain('성적');
        expect(used(view, 'member')).toEqual(expect.arrayContaining(['내 수업', '성적']));

        // Neither the report nor the stored session tells anything about the provider.
        const folder = path.join(lab.root, view.serviceId, view.runId);
        const files = await readdir(folder);
        const texts = await Promise.all(
            files
                .filter((file) => /\.(?:json|html)$/u.test(file))
                .map((file) => readFile(path.join(folder, file), 'utf8'))
        );
        expect(texts).toHaveLength(2);
        const [saved = ''] = await readdir(path.join(lab.root, 'sessions'));
        const session = await readFile(path.join(lab.root, 'sessions', saved), 'utf8');
        expect([...texts, session].join('\n')).not.toMatch(/typed-|person|localhost/u);
        expect(texts.join('\n')).not.toMatch(/"sid"/u);
    } finally {
        await runtime.close();
        await close();
        school.close();
    }
});
