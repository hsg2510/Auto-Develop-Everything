import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import {
    copyFile,
    mkdir,
    mkdtemp,
    realpath,
    rename,
    rm,
    symlink,
    writeFile,
} from 'node:fs/promises';
import { arch, homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { execute } from '@ade/model-cli';
import { ClaudeCliAdapter, ClaudeStructured } from './index.js';
import { ClaudeCli, flags } from './process.js';
import * as sandbox from './sandbox.js';
import { findToken } from './token.js';

const NAME = 'CLAUDE_CODE_OAUTH_TOKEN';
// Asks bwrap without the help of ADE, so a mistake of ADE cannot skip the tests that would find it.
const usable =
    process.platform === 'darwin' ||
    spawnSync('/usr/bin/bwrap', [
        '--unshare-user',
        '--unshare-pid',
        '--ro-bind',
        '/',
        '/',
        '--proc',
        '/proc',
        '/bin/true',
    ]).status === 0;
let folder = '';
beforeEach(async () => {
    folder = await mkdtemp(path.join(tmpdir(), 'ade-claude-test-'));
    vi.stubEnv(NAME, '');
});
afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await rm(folder, { recursive: true, force: true });
});
function put(file: string, text: string): Promise<void> {
    return writeFile(path.join(folder, file), text);
}
function git(...args: string[]): void {
    const who = ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid', '-c', 'commit.gpgsign=false'];
    execFileSync('git', [...who, ...args], { cwd: folder, stdio: 'ignore' });
}

it.each([
    ['from-shell', 'from-local', 'from-env', 'from-shell'],
    ['from-shell', undefined, undefined, 'from-shell'],
    [undefined, 'from-local', 'from-env', 'from-local'],
    ['', 'from-local', undefined, 'from-local'],
    [undefined, undefined, 'from-env', 'from-env'],
    ['', '', 'from-env', 'from-env'],
])(
    'AI-PROVIDER-02 takes the token of the shell %j, .env.local %j or .env %j',
    async (shell, local, env, expected) => {
        vi.stubEnv(NAME, shell);
        if (local !== undefined) await put('.env.local', `OTHER=1\n${NAME}="${local}"\n`);
        if (env !== undefined) await put('.env', `${NAME}=${env} # comment\n`);
        await expect(findToken(folder)).resolves.toBe(expected);
        // Nothing of the files may leak into this process or a later child.
        expect(process.env['OTHER']).toBeUndefined();
        expect(process.env[NAME]).toBe(shell);
    }
);
it('AI-PROVIDER-02 asks for a token if there is none', async () => {
    await put('.env', `${NAME}=\nANTHROPIC_API_KEY=key\n`);
    await expect(findToken(folder)).rejects.toThrow(/^CLAUDE_TOKEN_REQUIRED$/u);
});

it.each([
    ['ignored', true],
    ['not ignored', false],
    ['ignored but committed', false],
    ['ignored but a link to a committed file', false],
    ['in a broken repository', false],
    ['outside of a repository', true],
])('AI-PROVIDER-03 judges a token file that is %s', async (state, usable) => {
    await put('.env.local', `${NAME}=value\n`);
    if (state !== 'outside of a repository') git('init');
    if (state === 'ignored but committed') {
        git('add', '-f', '.env.local');
        git('commit', '-m', 'x');
    }
    if (state === 'ignored but a link to a committed file') {
        await rename(path.join(folder, '.env.local'), path.join(folder, 'config'));
        await symlink('config', path.join(folder, '.env.local'));
        git('add', 'config');
    }
    if (state.startsWith('ignored')) await put('.gitignore', '.env.local\n');
    if (state === 'in a broken repository') await put('.git/config', '[');
    const found = findToken(folder);
    await (usable
        ? expect(found).resolves.toBe('value')
        : expect(found).rejects.toThrow(/^CLAUDE_TOKEN_EXPOSED$/u));
});
it('AI-PROVIDER-03 does not mind an unprotected file whose token is not used', async () => {
    git('init');
    await put('.env', `${NAME}=value\n`);
    vi.stubEnv(NAME, 'from-shell');
    await expect(findToken(folder)).resolves.toBe('from-shell');
});

/** Starts a system program in the place of Claude, under the rules for Claude. */
async function confined(program: string, ...args: string[]): Promise<string> {
    await rm(path.join(folder, 'claude'), { force: true });
    await symlink(program, path.join(folder, 'claude'));
    vi.stubEnv('PATH', folder);
    const signal = AbortSignal.timeout(5000);
    return sandbox.isolated(
        (launch) => execute({ ...launch, args: [...launch.args, ...args] }, '', signal),
        'token-value'
    );
}
it.skipIf(!usable)(
    'AI-PROVIDER-10 AI-PROVIDER-17 keeps Claude away from files and programs and gives it one secret',
    async () => {
        vi.stubEnv('ANTHROPIC_API_KEY', 'api-key-value');
        const source = path.join(import.meta.dirname, 'index.ts');
        const marker = path.join(homedir(), '.ade-sandbox-test-' + path.basename(folder));
        await expect(confined('/bin/cat', '/dev/null')).resolves.toBe('');
        await expect(confined('/bin/cat', source)).rejects.toThrow('MODEL_EXIT');
        await expect(confined('/usr/bin/touch', marker)).rejects.toThrow('MODEL_EXIT');
        expect(existsSync(marker)).toBe(false);
        await expect(confined('/usr/bin/env', '/usr/bin/true')).rejects.toThrow('MODEL_EXIT');
        const env = await confined('/usr/bin/env');
        expect(env).toContain(NAME + '=token-value');
        expect(env).not.toContain('api-key-value');
        const home = /^HOME=(.+)$/mu.exec(env)?.[1] ?? '';
        expect(home).toMatch(/^(?:\/private)?\/tmp\/ade-model-/u);
        // What Claude writes there disappears with the call.
        expect(existsSync(home)).toBe(false);
    }
);

it.skipIf(!usable)(
    'AI-PROVIDER-17 starts no program that was written into the folder of the call',
    async () => {
        await symlink('/usr/bin/env', path.join(folder, 'claude'));
        vi.stubEnv('PATH', folder);
        const signal = AbortSignal.timeout(5000);
        // On Linux the loader is a program as well and could start a file that may not start itself.
        const loader = ['/lib64/ld-linux-x86-64.so.2', '/lib/ld-linux-aarch64.so.1'].filter(
            (file) => existsSync(file)
        );
        await sandbox.isolated(async (launch) => {
            const written = path.join(launch.cwd, 'written');
            await copyFile('/usr/bin/true', written);
            const start = (...args: string[]) =>
                execute({ ...launch, args: [...launch.args, ...args] }, '', signal);
            // The CLI itself may start again, so it is not the start that fails.
            await expect(start(launch.args.at(-1) ?? '')).resolves.toContain('HOME=');
            await expect(start(written)).rejects.toThrow('MODEL_EXIT');
            for (const file of loader)
                await expect(start(file, written)).rejects.toThrow('MODEL_EXIT');
        }, 'token-value');
    }
);

const question = {
    input: 'secret',
    schema: { $schema: 'x', type: 'object' },
    effort: 'low',
} as const;
function identity(value: unknown): unknown {
    return value;
}
function wantsList(value: unknown): unknown {
    if (!Array.isArray(value)) throw new Error('secret');
    return value;
}
function pretend(script: string) {
    // The pretended CLI needs no isolation, so these tests run without bwrap as well.
    vi.spyOn(process, 'platform', 'get').mockReturnValue('darwin');
    return vi.spyOn(sandbox, 'isolated').mockImplementation((run) =>
        run({
            cwd: folder,
            program: process.execPath,
            args: ['-e', script, '--'],
            env: {},
        })
    );
}
function ask(stdout: string, convert = identity): Promise<unknown> {
    vi.stubEnv(NAME, 'token-value');
    pretend('process.stdout.write(' + JSON.stringify(stdout) + ')');
    return new ClaudeCli(folder).ask({ ...question, timeoutMs: 5000 }, convert);
}
const answer = { ids: ['c1'] };
const final = { type: 'result', is_error: false, structured_output: answer };
it('AI-PROVIDER-11 takes the structured answer of the last message', async () => {
    await expect(ask(JSON.stringify(final))).resolves.toEqual(answer);
    // The setting `verbose` of a user prints all messages.
    await expect(ask(JSON.stringify([{ type: 'system' }, final]))).resolves.toEqual(answer);
});
it.each([
    ['an answer outside the contract', JSON.stringify(final), wantsList],
    ['no answer', JSON.stringify({ ...final, structured_output: undefined }), identity],
    ['an error', JSON.stringify({ ...final, is_error: true }), identity],
    ['no result', JSON.stringify([{ type: 'system' }]), identity],
    ['too much', JSON.stringify({ ...final, structured_output: 'x'.repeat(65_537) }), identity],
    ['no JSON', 'secret', identity],
])('AI-PROVIDER-11 refuses %s without its content', async (_name, stdout, convert) => {
    await expect(ask(stdout, convert)).rejects.toThrow(/^CLAUDE_MALFORMED_RESPONSE$/u);
});
it('AI-PROVIDER-10 starts Claude without tools, without the user settings and without secrets', () => {
    const args = flags({ ...question, timeoutMs: 1 });
    expect(args[args.indexOf('--tools') + 1]).toBe('');
    expect(args).toEqual(
        expect.arrayContaining(['--safe-mode', '--strict-mcp-config', '--no-session-persistence'])
    );
    expect(args[args.indexOf('--effort') + 1]).toBe('low');
    // Claude refuses a schema that names a dialect.
    expect(args[args.indexOf('--json-schema') + 1]).toBe('{"type":"object"}');
    expect(args.join(' ')).not.toMatch(/secret|token/u);
});
it('AI-PROVIDER-14 needs a token only where Claude can be isolated', async () => {
    const cli = new ClaudeCli(folder);
    vi.spyOn(process, 'platform', 'get').mockReturnValue('darwin');
    await expect(cli.ready()).rejects.toThrow(/^CLAUDE_TOKEN_REQUIRED$/u);
    await expect(cli.ask({ ...question, timeoutMs: 5000 }, identity)).rejects.toThrow(
        /^CLAUDE_TOKEN_REQUIRED$/u
    );
    vi.spyOn(process, 'platform', 'get').mockReturnValue('win32');
    await expect(cli.ready()).resolves.toBeUndefined();
    await expect(cli.ask({ ...question, timeoutMs: 5000 }, identity)).rejects.toThrow(
        /^CLAUDE_UNAVAILABLE$/u
    );
});
it('AI-PROVIDER-19 prefers the program for this Linux over the command of the npm package', async () => {
    vi.spyOn(process, 'platform', 'get').mockReturnValue('linux');
    const root = await realpath(folder);
    const owner = path.join(root, 'lib/node_modules/@anthropic-ai/claude-code');
    const command = path.join(owner, 'bin/claude.exe');
    await mkdir(path.dirname(command), { recursive: true });
    await mkdir(path.join(root, 'bin'));
    await writeFile(command, '');
    await symlink(command, path.join(root, 'bin/claude'));
    vi.stubEnv('PATH', path.join(root, 'bin'));
    expect(sandbox.nativeClaude()).toBe(command);
    const platform = path.join(owner, 'node_modules/@anthropic-ai/claude-code-linux-' + arch());
    await mkdir(platform, { recursive: true });
    await writeFile(path.join(platform, 'claude'), '');
    expect(sandbox.nativeClaude()).toBe(path.join(platform, 'claude'));
});

const page = {
    serviceId: 'private',
    stateId: 'state',
    candidates: [{ id: 'c1', name: 'List', role: 'button', kind: 'click', context: 'nav' }],
    destinations: [],
    knownFeatures: [],
    changes: [],
} as const;
const analysis = {
    proposals: [
        {
            candidateId: 'c1',
            name: 'Show list',
            category: 'Read',
            expectedEffect: 'List appears',
            mergeWith: null,
        },
    ],
    nextActionIds: ['c1'],
};
it('AI-PROVIDER-11 checks an analysis against the real contract', async () => {
    vi.stubEnv(NAME, 'token-value');
    const adapter = new ClaudeCliAdapter(folder);
    // The program answers only if it got the schema of the analysis and the lower effort.
    const checks =
        "const a=process.argv;if(!a.includes('low')||!a.join().includes('nextActionIds'))process.exit(1);";
    const answers = (value: unknown) => {
        const text = JSON.stringify({ ...final, structured_output: value });
        pretend(checks + 'process.stdout.write(' + JSON.stringify(text) + ')');
    };
    answers(analysis);
    await expect(adapter.propose(page)).resolves.toMatchObject(analysis);
    for (const bad of [
        { ...analysis, code: 'ls' },
        { ...analysis, nextActionIds: Array.from({ length: 51 }, () => 'c1') },
    ]) {
        answers(bad);
        await expect(adapter.propose(page)).rejects.toThrow(/^CLAUDE_MALFORMED_RESPONSE$/u);
    }
});
it('AI-ASK-07 asks an isolated Claude for an answer in the chosen form', async () => {
    vi.stubEnv(NAME, 'token-value');
    const schema = {
        type: 'object',
        properties: { purpose: { type: 'string' } },
        required: ['purpose'],
        additionalProperties: false,
    };
    // The program answers with what it got on stdin and with its arguments.
    const isolated = pretend(
        "const t=require('fs').readFileSync(0,'utf8');const purpose=JSON.stringify([t,process.argv]);" +
            "console.log(JSON.stringify({type:'result',is_error:false,structured_output:{purpose}}))"
    );
    const question = { input: 'secret', schema, effort: 'medium', timeoutMs: 5000 } as const;
    const { purpose } = await new ClaudeStructured().ask(question);
    const [stdin, args] = JSON.parse(String(purpose)) as [string, string[]];
    expect(isolated).toHaveBeenCalledOnce();
    expect(stdin).toBe('secret');
    expect(args.join(' ')).not.toContain('secret');
    expect(args[args.indexOf('--effort') + 1]).toBe('medium');
    expect(JSON.parse(args[args.indexOf('--json-schema') + 1] ?? '')).toEqual(schema);
});
