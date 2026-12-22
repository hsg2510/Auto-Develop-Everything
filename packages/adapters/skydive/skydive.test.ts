import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LoginWindow } from '@ade/ports';
import { SkydiveLoginAdapter } from './index.js';

// A fake executable that follows the documented contract. The real tool is never started.
let folder = '';
const window: LoginWindow = {
    title: '[ADE-TEST42]',
    origin: 'http://127.0.0.1:4100',
    purpose: 'The user signs in to the service in person.',
};
const ready = { ok: true, ready: true, preferred_mode: 'panel', composer_warm: false };
interface Reply {
    readonly check?: unknown;
    readonly task?: unknown;
    readonly exit?: number;
    readonly hangs?: boolean;
}
async function command(reply: Reply): Promise<string> {
    const file = path.join(folder, 'skydive');
    const output = JSON.stringify(reply.task ?? { ok: true, submitted: true, answer: 'FRONT' });
    const source = `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
const stdin = args.includes('-') ? fs.readFileSync(0, 'utf8') : '';
fs.appendFileSync(${JSON.stringify(path.join(folder, 'calls'))},
    JSON.stringify({ args, stdin, env: Object.keys(process.env) }) + require('node:os').EOL);
if (args[0] === '--check') console.log(${JSON.stringify(JSON.stringify(reply.check ?? ready))});
else if (${String(reply.hangs === true)}) setInterval(() => {}, 1000);
else { process.stdout.write(${JSON.stringify(output)}); process.exitCode = ${String(reply.exit ?? 0)}; }
`;
    await writeFile(file, source, { mode: 0o700 });
    return file;
}
async function calls(): Promise<{ args: string[]; stdin: string; env: string[] }[]> {
    const log = await readFile(path.join(folder, 'calls'), 'utf8').catch(() => '');
    return log
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as { args: string[]; stdin: string; env: string[] });
}
const never = () => new AbortController().signal;
beforeEach(async () => {
    folder = await mkdtemp(path.join(tmpdir(), 'ade-skydive-'));
});
afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(folder, { recursive: true, force: true });
});

it('needs an explicit path and is unavailable when nothing is installed there', async () => {
    expect(() => new SkydiveLoginAdapter({ executable: 'skydive-mac-cli' })).toThrow('absolute');
    const missing = new SkydiveLoginAdapter({ executable: path.join(folder, 'missing') });
    expect(await missing.available(never())).toBe(false);
    expect(await missing.assist(window, never())).toBe('failed');
});

it('is available only when the tool reports itself ready', async () => {
    const cases: [unknown, boolean][] = [
        [ready, true],
        [{ ok: true, ready: false }, false],
        [{ ok: false, ready: true }, false],
        ['ready', false],
    ];
    for (const [check, expected] of cases) {
        const adapter = new SkydiveLoginAdapter({ executable: await command({ check }) });
        expect(await adapter.available(never())).toBe(expected);
    }
    for (const { args, stdin } of await calls())
        expect({ args, stdin }).toEqual({ args: ['--check', '--json'], stdin: '' });
});

it('sends one task that only names the window and forbids signing in', async () => {
    vi.stubEnv('ADE_TEST_SECRET', 'hidden');
    const executable = await command({});
    const adapter = new SkydiveLoginAdapter({ executable, timeoutMs: 30_000 });
    expect(await adapter.assist(window, never())).toBe('returned');
    // The same window is never requested twice.
    expect(await adapter.assist(window, never())).toBe('declined');
    const sent = await calls();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.args).toEqual(['--json', '--timeout', '30', '-']);
    expect(sent[0]?.stdin).toContain('[ADE-TEST42]');
    expect(sent[0]?.stdin).toMatch(/Do not click, type.*Do not sign in.*consent/s);
    expect(sent[0]?.env).not.toContain('ADE_TEST_SECRET');
});

it('reduces every other answer to a status without raw output or a retry', async () => {
    const secret = 'alice@example.com on the desktop';
    const cases: [Reply, string][] = [
        [{ task: { ok: true, submitted: true, answer: 'MISSING' } }, 'declined'],
        [{ task: { ok: true, submitted: true, answer: secret } }, 'declined'],
        [
            { task: { ok: false, submitted: false, code: 'busy', retryable: true }, exit: 75 },
            'declined',
        ],
        [
            { task: { ok: false, submitted: true, code: 'timeout', error: secret }, exit: 2 },
            'failed',
        ],
        [{ task: secret, exit: 1 }, 'failed'],
    ];
    for (const [reply, expected] of cases) {
        await rm(path.join(folder, 'calls'), { force: true });
        const adapter = new SkydiveLoginAdapter({ executable: await command(reply) });
        expect(await adapter.assist(window, never())).toBe(expected);
        expect(await calls()).toHaveLength(1);
    }
});

it('stops waiting when the hand-over is cancelled', async () => {
    const adapter = new SkydiveLoginAdapter({ executable: await command({ hangs: true }) });
    const abort = new AbortController();
    const waiting = adapter.assist(window, abort.signal);
    await vi.waitFor(async () => {
        expect(await calls()).toHaveLength(1);
    }, 5000);
    abort.abort();
    expect(await waiting).toBe('failed');
    const later = { ...window, title: '[ADE-LATER1]' };
    expect(await adapter.assist(later, abort.signal)).toBe('declined');
});
