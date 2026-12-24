// 정답표가 앱과 맞는지 확인한다. 명세를 쓰는 agent에게 보여 주지 않는다.
// node check.mjs [F3 C1 M7 …]
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { conflicts, facts } from './check-facts.mjs';
import { mutants } from './check-mutants.mjs';
import oracle from './oracle.mjs';

const here = import.meta.dirname;
const folder = await mkdtemp(path.join(process.env.CHECK_FOLDER ?? tmpdir(), 'workshop-'));
const materialize = (name, bug = '') => {
    const target = path.join(folder, name);
    execFileSync('node', [path.join(here, '../../tools/materialize.mjs'), 'workshop', target, bug]);
    return target;
};
const browser = await chromium.launch();
let port = 4480;

/** 앱을 새로 띄우고 일을 시킨 뒤 끈다. */
async function withApp(app, work, flags = '') {
    port = port === 4499 ? 4481 : port + 1;
    const base = `http://127.0.0.1:${port}`;
    const env = {
        ...process.env,
        PORT: String(port),
        WORKSHOP_FLAGS: flags,
        APP_NOW: '2026-05-15T11:00:00',
    };
    const server = spawn('node', ['server/start.mjs'], {
        cwd: app,
        env,
        stdio: ['ignore', 'pipe', 'inherit'],
    });
    const contexts = [];
    try {
        await once(server.stdout, 'data');
        return await work(createDriver(base, contexts));
    } finally {
        for (const context of contexts) await context.close();
        server.kill();
        await once(server, 'exit');
    }
}
function createDriver(base, contexts) {
    const window = async (options = {}) => {
        const context = await browser.newContext({
            baseURL: base,
            viewport: { width: 1200, height: 800 },
            ...options,
        });
        contexts.push(context);
        const page = await context.newPage();
        page.setDefaultTimeout(3000);
        return page;
    };
    const enter = async (page, who, to) => {
        await page.goto('/login');
        await page.getByRole('button', { name: who }).click();
        if (to) await page.goto(to);
        return page;
    };
    return { window, enter, as: async (who, to, options) => enter(await window(options), who, to) };
}
const wanted = new Set(process.argv.slice(2));
let failed = 0;
async function step(id, text, work) {
    if (wanted.size > 0 && !wanted.has(id)) return;
    try {
        const note = await work();
        console.log(`통과 ${id}${note ? ` ${note}` : ''}`);
    } catch (error) {
        failed += 1;
        console.log(
            `실패 ${id} ${text}\n    ${String(error.stack).split('\n').slice(0, 14).join('\n    ')}`
        );
    }
}
function same(name, listed, checks) {
    if (listed.length !== checks.length)
        throw new Error(`${name}: 정답표 ${listed.length}개, 확인 ${checks.length}개`);
}
same('facts', oracle.facts, facts);
same('conflicts', oracle.conflicts, conflicts);
same('mutants', oracle.mutants, mutants);

const original = materialize('original');
for (const [kind, texts, checks] of [
    ['F', oracle.facts, facts],
    ['C', oracle.conflicts, conflicts],
]) {
    for (const [at, check] of checks.entries()) {
        await step(`${kind}${at + 1}`, texts[at], async () => {
            for (const part of [check].flat()) {
                await withApp(original, part.work ?? part, part.flags);
            }
        });
    }
}
for (const [at, { look, right, wrong }] of mutants.entries()) {
    const id = `M${at + 1}`;
    await step(id, oracle.mutants[at].what, async () => {
        const before = await withApp(original, look);
        const after = await withApp(materialize(id, String(at + 1)), look);
        if (before !== right || after !== wrong)
            throw new Error(`원래 앱 ‘${before}’, 버그를 심은 앱 ‘${after}’`);
        return `‘${before}’ → ‘${after}’`;
    });
}
await browser.close();
await rm(folder, { recursive: true, force: true });
console.log(failed === 0 ? '모두 통과했습니다.' : `${failed}개가 어긋났습니다.`);
process.exitCode = failed === 0 ? 0 : 1;
