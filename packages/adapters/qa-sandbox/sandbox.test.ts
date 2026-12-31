import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { CheckCall, Json } from '@ade/contracts';
import type { CheckHands } from '@ade/ports';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SandboxedChecks } from './index.js';

let folder = '';
beforeEach(async () => {
    folder = await realpath(await mkdtemp(path.join(tmpdir(), 'ade-sandbox-')));
    await mkdir(path.join(folder, 'checks'));
    await mkdir(path.join(folder, 'lib'));
});
afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(folder, { recursive: true, force: true });
});
const host = new SandboxedChecks({ observeMs: 3000, judgeMs: 1500 });
const calls: CheckCall[] = [];
const hands: CheckHands = {
    use(call): Promise<Json> {
        calls.push(call);
        return Promise.resolve([{ text: 'Milk' }]);
    },
};
const card = `id: 'one', title: 'One', covers: ['TODO-01'], risk: 'People lose entries', start: '/todos',
    evidence: [{ criterion: 'TODO-01', quote: 'in the list' }],
    accepts: [{ name: 'shown', seen: ['Milk'] }],
    rejects: [{ name: 'lost', breaks: 'TODO-01', seen: ['x'] }],
    faults: [{ kind: 'page', name: 'gone', breaks: 'TODO-01', css: 'li', change: { to: 'removed' } }],`;
function put(name: string, text: string): Promise<void> {
    return writeFile(path.join(folder, name), text);
}
function check(observe: string, judge = 'return [];', head = ''): Promise<void> {
    return put(
        'checks/one.mjs',
        `${head}\nexport default { ${card}\nasync observe(qa) { ${observe} },\njudge(seen) { ${judge} } };`
    );
}
const observe = () => host.observe(folder, 'one', hands, new AbortController().signal);

describe.skipIf(process.platform !== 'darwin')('on a computer with a sandbox', () => {
    it('QA-AGENT-14 lets a check ask, and gives its answer to a judge that knows nothing else', async () => {
        await put(
            'lib/names.mjs',
            'export const namesOf = (list) => list.map(({ text }) => text);'
        );
        await check(
            `globalThis.kept = 1; await qa.click({ role: 'button', name: 'Add' }); return namesOf(await qa.see({ css: 'li' }));`,
            `return seen[0] === 'Milk' && globalThis.kept === undefined ? [] : [{ criterion: 'TODO-01', expected: 'Milk', actual: String(seen[0]) }];`,
            `import { namesOf } from '../lib/names.mjs';`
        );
        calls.length = 0;
        const seen = await observe();
        expect(seen).toEqual({ status: 'done', value: ['Milk'] });
        expect(calls).toMatchObject([
            { kind: 'act', step: { kind: 'click', target: { name: 'Add' } } },
            { kind: 'see', query: { css: 'li', atLeast: 1 } },
        ]);
        expect(await host.judge(folder, 'one', ['Milk'])).toEqual({ status: 'done', value: [] });
        expect(await host.judge(folder, 'one', ['Bread'])).toMatchObject({
            value: [{ criterion: 'TODO-01', actual: 'Bread' }],
        });
    });
    it('QA-AGENT-14 describes checks and names what is wrong with the others', async () => {
        await check('return 1;');
        await put('checks/two.mjs', `export default { ${card} observe() {}, judge() {} };`);
        await put('checks/three.mjs', 'export default {');
        await put('checks/four.mjs', 'export default { id: 1, observe() {}, judge() {} };');
        const { cards, problems } = await host.describe(folder);
        expect(cards.map(({ id, role }) => [id, role])).toEqual([['one', 'guest']]);
        expect(problems.map((item) => item.check).toSorted()).toEqual(['four', 'three', 'two']);
    });

    it.each([
        ['node:fs', 'import refused: node:fs'],
        ['fs', 'import refused: fs'],
        ['node:child_process', 'import refused'],
        ['node:net', 'import refused'],
        ['playwright', 'import refused: playwright'],
        ['data:text/javascript,export default 1', 'import refused'],
        ['https://example.com/x.mjs', 'import refused'],
        ['../../outside.mjs', 'import refused'],
    ])('QA-AGENT-14 refuses to import %s', async (name, reason) => {
        await check(`await import(${JSON.stringify(name)}); return 'loaded';`);
        expect(await observe()).toMatchObject({
            status: 'failed',
            reason: expect.stringContaining(reason) as string,
        });
    });
    it('QA-AGENT-14 takes away code from texts, the environment and the network functions', async () => {
        vi.stubEnv('ADE_LOGIN_SECRET', 'parent-secret');
        await check(`const tried = [];
            for (const make of [() => Function('return 1')(), () => (0, eval)('1'), () => (async () => {}).constructor('return 1')()])
                try { make(); tried.push('ran'); } catch (error) { tried.push(error.name); }
            return [...tried, ...['process', 'fetch', 'WebSocket', 'require', 'Buffer', 'setTimeout'].map((name) => typeof globalThis[name])];`);
        expect(await observe()).toEqual({
            status: 'done',
            value: [
                ...Array.from({ length: 3 }, () => 'EvalError'),
                ...Array.from({ length: 6 }, () => 'undefined'),
            ],
        });
    });
    it('QA-AGENT-14 ends a calculation that never ends, in either function', async () => {
        await check('for (;;) {}', 'for (;;) {}');
        expect(await observe()).toEqual({ status: 'failed', reason: 'time limit' });
        expect(await host.judge(folder, 'one', null)).toMatchObject({ reason: 'time limit' });
        const other = new SandboxedChecks({ observeMs: 60_000 });
        const signal = AbortSignal.timeout(300);
        expect(await other.observe(folder, 'one', hands, signal)).toMatchObject({
            reason: 'cancelled',
        });
    });
    it('QA-AGENT-14 refuses requests that are not part of the contract', async () => {
        await check(`return await qa.data('https://example.com/secret');`);
        expect(await observe()).toMatchObject({ status: 'failed' });
        await check(`return await qa.see({ css: 'li', script: 'alert(1)' });`);
        expect(await observe()).toMatchObject({ status: 'failed' });
        await check('return 1;', `return [{ criterion: 'nothing' }];`);
        expect(await host.judge(folder, 'one', 1)).toMatchObject({ status: 'failed' });
    });
});

/** What is left if generated code gets around everything that JavaScript can refuse. */
describe.skipIf(process.platform !== 'darwin')('below the language', () => {
    it('QA-AGENT-14 is stopped by the operating system alone', async () => {
        const { confined } = await import('./launch.js');
        const { execFile } = await import('node:child_process');
        const server = createServer((_request, response) => response.end('reached'));
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        const { port } = server.address() as AddressInfo;
        const outside = path.join(homedir(), '.ade-sandbox-' + path.basename(folder));
        const script = `
            const fs = process.getBuiltinModule('node:fs'), net = process.getBuiltinModule('node:net');
            const run = process.getBuiltinModule('node:child_process');
            const attempt = (work) => { try { work(); return 'done'; } catch (error) { return error.code; } };
            const out = {
                read: attempt(() => fs.readFileSync(${JSON.stringify(import.meta.filename)})),
                write: attempt(() => fs.writeFileSync(${JSON.stringify(outside)}, 'x')),
                own: attempt(() => fs.writeFileSync('x', 'x')),
                run: run.spawnSync('/bin/echo', ['x']).error?.code ?? 'done',
                env: Object.keys(process.env).filter((name) => !name.startsWith('__CF')),
            };
            const socket = net.connect(${String(port)}, '127.0.0.1');
            socket.on('connect', () => { console.log(JSON.stringify({ ...out, net: 'done' })); process.exit(); });
            socket.on('error', (error) => { console.log(JSON.stringify({ ...out, net: error.code })); });`;
        const { program, args, cwd } = confined(folder);
        const own = args.filter((arg) => !/^--(?:permission|allow|disallow)/u.test(arg));
        const at = own.indexOf('--eval');
        const stdout = await new Promise<string>((resolve) => {
            const all = [...own.slice(0, at + 1), script];
            execFile(program, all, { cwd, env: {} }, (_error, text) => {
                resolve(text);
            });
        });
        server.close();
        expect(JSON.parse(stdout)).toEqual({
            read: 'EPERM',
            write: 'EPERM',
            own: 'EPERM',
            run: 'EPERM',
            net: 'EPERM',
            env: [],
        });
    });
});
it('QA-AGENT-14 refuses to run anything on a computer without a sandbox', async () => {
    const platform = vi.spyOn(process, 'platform', 'get').mockReturnValue('linux');
    try {
        await expect(host.ready()).rejects.toThrow(/^sandbox-unavailable$/u);
        await check('return 1;');
        await expect(observe()).rejects.toThrow(/^sandbox-unavailable$/u);
    } finally {
        platform.mockRestore();
    }
});
