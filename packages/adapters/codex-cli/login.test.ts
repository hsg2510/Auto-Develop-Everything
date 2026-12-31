import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CodexCli } from './process.js';
import * as sandbox from './sandbox.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const now = Date.UTC(2026, 11, 27);
let home = '';
beforeEach(async () => {
    home = await mkdtemp(path.join(tmpdir(), 'ade-codex-test-'));
    vi.stubEnv('CODEX_HOME', home);
    vi.spyOn(process, 'platform', 'get').mockReturnValue('darwin');
});
afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await rm(home, { recursive: true, force: true });
});
function login(content: unknown): Promise<void> {
    const text = typeof content === 'string' ? content : JSON.stringify(content);
    return writeFile(path.join(home, 'auth.json'), text);
}
function part(value: object): string {
    return Buffer.from(JSON.stringify(value)).toString('base64url');
}
function jwt(payload: object): string {
    return [part({ alg: 'none' }), part(payload), 'signature'].join('.');
}
/** A login as `codex login` stores it for a ChatGPT plan. */
function plan(access: string, refreshed = now): object {
    return {
        auth_mode: 'chatgpt',
        OPENAI_API_KEY: null,
        tokens: { id_token: 'x', access_token: access, refresh_token: 'x', account_id: 'x' },
        last_refresh: new Date(refreshed).toISOString(),
    };
}
function until(ms: number): object {
    return plan(jwt({ exp: (now + ms) / 1000 }));
}
const cli = () => new CodexCli(() => now);

it.each([
    ['no file', undefined],
    ['no JSON', 'secret'],
    ['no credentials', { auth_mode: 'chatgpt', OPENAI_API_KEY: null, tokens: null }],
    ['nothing at all', {}],
    ['an expired token', until(-MINUTE)],
    ['a token for 59 minutes', until(59 * MINUTE)],
    ['an unreadable token of 9 days ago', plan('opaque', now - 9 * DAY)],
])('AI-PROVIDER-04 asks for a login if there is %s', async (_name, content) => {
    if (content !== undefined) await login(content);
    await expect(cli().ready()).rejects.toThrow(/^CODEX_LOGIN_REQUIRED$/u);
});
it.each([
    ['a token for 61 minutes', until(61 * MINUTE)],
    [
        'an old login whose token is still good',
        plan(jwt({ exp: (now + DAY) / 1000 }), now - 9 * DAY),
    ],
    ['an unreadable token of 7 days ago', plan('opaque', now - 7 * DAY)],
    ['an API key', { auth_mode: 'apikey', OPENAI_API_KEY: 'key' }],
    ['an API key without a mode', { OPENAI_API_KEY: 'key' }],
    ['an access token that is never refreshed', { personal_access_token: 'key' }],
])('AI-PROVIDER-04 starts with %s', async (_name, content) => {
    await login(content);
    await expect(cli().ready()).resolves.toBeUndefined();
});

it('AI-PROVIDER-05 checks the login again before each question', async () => {
    const isolated = vi.spyOn(sandbox, 'isolated').mockResolvedValue('');
    const question = { input: '', schema: {}, effort: 'low', timeoutMs: 5000 } as const;
    const ask = () => cli().ask(question, (answer) => answer);
    await login(until(9 * MINUTE));
    await expect(ask()).rejects.toThrow(/^CODEX_LOGIN_REQUIRED$/u);
    expect(isolated).not.toHaveBeenCalled();
    await login(until(11 * MINUTE));
    await expect(ask()).rejects.toThrow(/^CODEX_MALFORMED_RESPONSE$/u);
    expect(isolated).toHaveBeenCalledOnce();
});
const plain = { input: '', schema: {}, effort: 'low', timeoutMs: 5000 } as const;
it('AI-PROVIDER-14 needs no login where Codex cannot be isolated', async () => {
    vi.spyOn(process, 'platform', 'get').mockReturnValue('win32');
    await expect(cli().ready()).resolves.toBeUndefined();
    await expect(cli().ask(plain, (answer) => answer)).rejects.toThrow(/^CODEX_UNAVAILABLE$/u);
});
it('AI-PROVIDER-19 cannot ask Codex if npm added no program for this computer', async () => {
    await login({ OPENAI_API_KEY: 'key' });
    const command = path.join(home, 'lib/node_modules/@openai/codex/bin/codex.js');
    await mkdir(path.dirname(command), { recursive: true });
    await writeFile(command, '');
    await mkdir(path.join(home, 'bin'));
    await symlink(command, path.join(home, 'bin/codex'));
    vi.stubEnv('PATH', path.join(home, 'bin'));
    await expect(cli().ask(plain, (answer) => answer)).rejects.toThrow(/^CODEX_UNAVAILABLE$/u);
});
