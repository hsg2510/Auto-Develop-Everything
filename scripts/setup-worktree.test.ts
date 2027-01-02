import { execFileSync, spawnSync } from 'node:child_process';
import {
    chmod,
    copyFile,
    mkdir,
    mkdtemp,
    readdir,
    readFile,
    realpath,
    rm,
    symlink,
    writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = 'scripts/setup-worktree.sh';
/** Everything the script may take from the system. Node.js and pnpm are never among them. */
const SYSTEM_TOOLS = ['bash', 'chmod', 'dirname', 'env', 'mktemp', 'rm', 'sed'];
const STEPS = [
    'pnpm install --frozen-lockfile',
    'pnpm exec playwright install chromium',
    'pnpm build',
    'pnpm exec ade --help',
];
let base: string;
let project: string;
let home: string;
let bin: string;
let nvm: string;
beforeEach(async () => {
    base = await realpath(await mkdtemp(path.join(os.tmpdir(), 'ade worktree ')));
    project = path.join(base, 'my project');
    home = path.join(base, 'home folder');
    bin = path.join(base, 'bin');
    nvm = path.join(home, '.nvm');
    for (const folder of [path.join(project, 'scripts'), home, bin, path.join(base, 'tmp')])
        await mkdir(folder, { recursive: true });
    await copyFile(SCRIPT, path.join(project, SCRIPT));
    await writeFile(path.join(project, '.nvmrc'), '24.22.1\n');
    await writeFile(
        path.join(project, 'package.json'),
        JSON.stringify(
            { packageManager: 'pnpm@10.33.0', engines: { node: '>=24.22.1' } },
            undefined,
            4
        )
    );
    for (const tool of SYSTEM_TOOLS) await symlink(systemTool(tool), path.join(bin, tool));
    await system('Linux');
});
afterEach(() => rm(base, { recursive: true, force: true }));

function systemTool(name: string): string {
    const env = { PATH: '/usr/bin:/bin' };
    return execFileSync('/bin/sh', ['-c', `command -v ${name}`], { env, encoding: 'utf8' }).trim();
}
async function program(file: string, body: string): Promise<void> {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, `#!/bin/sh\n${body}\n`);
    await chmod(file, 0o755);
}
const system = (name: string) => program(path.join(bin, 'uname'), `echo ${name}`);
const node = (folder: string, version: string) =>
    program(path.join(folder, 'node'), `echo v${version}`);
const nvmNode = (version: string, root = nvm) =>
    node(path.join(root, 'versions/node', `v${version}`, 'bin'), version);

interface Pnpm {
    readonly version?: string;
    /** The step that fails, and the exit code it fails with. */
    readonly fails?: string;
    readonly code?: number;
}
/** Leaves a line for every step: which pnpm ran, where, with which Node.js and what it was told. */
function pnpmBody(name: string, { version = '10.33.0', fails = '-', code = 1 }: Pnpm): string {
    return `if [ "$*" = --version ]; then echo ${version}; exit; fi
echo "${name}|$PWD|$(node --version)|\${PLAYWRIGHT_SKIP_BROWSER_GC:-}|pnpm $*" >>"$ADE_TEST_LOG"
if [ "pnpm $*" = "${fails}" ]; then exit ${String(code)}; fi
if [ "$*" = build ]; then pnpm --filter @ade/web build; fi`;
}
const pnpm = (folder: string, options: Pnpm = {}) =>
    program(path.join(folder, 'pnpm'), pnpmBody(path.relative(base, folder), options));

interface Ran {
    readonly status: number | null;
    readonly stdout: string;
    readonly stderr: string;
    readonly calls: readonly Call[];
}
interface Call {
    readonly by: string;
    readonly cwd: string;
    readonly node: string;
    readonly keepsBrowsers: string;
    readonly command: string;
}
async function setup(more: Readonly<Record<string, string>> = {}): Promise<Ran> {
    const log = path.join(base, 'calls.log');
    await writeFile(log, '');
    const env = { PATH: bin, HOME: home, TMPDIR: path.join(base, 'tmp'), ADE_TEST_LOG: log };
    const ran = spawnSync('/bin/bash', [path.join(project, SCRIPT)], {
        cwd: base,
        env: { ...env, ...more },
        encoding: 'utf8',
    });
    const written = await readFile(log, 'utf8');
    const calls = written
        .split('\n')
        .filter(Boolean)
        .map((line) => call(line));
    return { status: ran.status, stdout: ran.stdout, stderr: ran.stderr, calls };
}
function call(line: string): Call {
    const [by = '', cwd = '', version = '', keepsBrowsers = '', command = ''] = line.split('|');
    return { by, cwd, node: version, keepsBrowsers, command };
}
/** The steps themselves, without the pnpm that the build starts. */
const steps = (ran: Ran) =>
    ran.calls.map(({ command }) => command).filter((command) => !command.includes('--filter'));
const nodes = (ran: Ran) => [...new Set(ran.calls.map((one) => one.node))];
const runners = (ran: Ran) => [...new Set(ran.calls.map((one) => one.by))];

describe('worktree setup', () => {
    it('WORKTREE-SETUP-01 Paseo starts the script and keeps its own indentation', async () => {
        const text = await readFile('paseo.json', 'utf8');
        const config = { worktree: { setup: [`bash ${SCRIPT}`] } };
        expect(text).toBe(`${JSON.stringify(config, undefined, 2)}\n`);
        const ignored = await readFile('.prettierignore', 'utf8');
        expect(ignored.split('\n')).toContain('/paseo.json');
    });

    it('WORKTREE-SETUP-02 runs the four steps in order from the root of a path with spaces', async () => {
        await node(bin, '24.22.3');
        await pnpm(bin);
        const ran = await setup();
        expect(ran).toMatchObject({ status: 0, stderr: '' });
        expect(steps(ran)).toEqual(STEPS);
        expect(new Set(ran.calls.map(({ cwd }) => cwd))).toEqual(new Set([project]));
        const keeping = ran.calls.filter(({ keepsBrowsers }) => keepsBrowsers === '1');
        expect(keeping.map(({ command }) => command)).toEqual([STEPS[1]]);
    });

    it.each(STEPS.map((step, index) => ({ step, index })))(
        'WORKTREE-SETUP-03 stops at once when "$step" fails',
        async ({ step, index }) => {
            await node(bin, '24.22.1');
            await pnpm(bin, { fails: step, code: 7 });
            const ran = await setup();
            expect(ran.status).toBe(7);
            expect(steps(ran)).toEqual(STEPS.slice(0, index + 1));
            expect(ran.stderr).toContain(step);
        }
    );

    it.each([
        { onPath: '24.22.1', inNvm: ['24.22.1'], used: 'v24.22.1' },
        { onPath: '24.22.3', inNvm: ['24.22.1'], used: 'v24.22.3' },
        { onPath: '26.15.0', inNvm: [], used: 'v26.15.0' },
        { onPath: '24.22.0', inNvm: ['24.22.1'], used: 'v24.22.1' },
        { onPath: '9.99.99', inNvm: ['24.22.1'], used: 'v24.22.1' },
        { onPath: undefined, inNvm: ['24.22.1', '24.22.3'], used: 'v24.22.1' },
        { onPath: undefined, inNvm: ['20.20.0', '24.22.3', '26.13.1'], used: 'v24.22.3' },
        { onPath: undefined, inNvm: ['24.9.0', '24.22.3', '24.100.0'], used: 'v24.100.0' },
    ])(
        'WORKTREE-SETUP-04 uses Node.js $used when PATH has $onPath and nvm has $inNvm',
        async ({ onPath, inNvm, used }) => {
            if (onPath !== undefined) await node(bin, onPath);
            for (const version of inNvm) await nvmNode(version);
            await pnpm(bin);
            const ran = await setup();
            expect(ran).toMatchObject({ status: 0, stderr: '' });
            expect(nodes(ran)).toEqual([used]);
        }
    );

    it('WORKTREE-SETUP-04 looks in NVM_DIR before ~/.nvm', async () => {
        const moved = path.join(base, 'moved nvm');
        await nvmNode('24.22.3', moved);
        await nvmNode('24.22.1');
        await pnpm(bin);
        expect(nodes(await setup({ NVM_DIR: moved }))).toEqual(['v24.22.3']);
        expect(nodes(await setup({ NVM_DIR: path.join(base, 'gone') }))).toEqual(['v24.22.1']);
    });

    it.each([
        { inNvm: [], what: 'no nvm' },
        { inNvm: ['20.20.0', '24.22.0', '26.13.1'], what: 'no matching version in nvm' },
    ])('WORKTREE-SETUP-05 explains what to install when there is $what', async ({ inNvm }) => {
        for (const version of inNvm) await nvmNode(version);
        await pnpm(bin);
        const ran = await setup();
        expect(ran).toMatchObject({ status: 1, calls: [] });
        expect(ran.stderr).toContain('Node.js 24.22.1 이상이 필요합니다');
        expect(ran.stderr).toContain('nvm install 24.22.1');
    });

    it.each([
        { name: 'PNPM_HOME', folder: 'pnpm home', env: true },
        { name: 'PNPM_HOME/bin', folder: 'pnpm home/bin', env: true },
        { name: 'the Linux default', folder: 'home folder/.local/share/pnpm', env: false },
    ])('WORKTREE-SETUP-06 uses pnpm from $name, also inside the build', async ({ folder, env }) => {
        await node(bin, '24.22.1');
        await pnpm(bin, { version: '9.15.0' });
        await pnpm(path.join(base, folder));
        const ran = await setup(env ? { PNPM_HOME: path.join(base, 'pnpm home') } : {});
        expect(ran).toMatchObject({ status: 0, stderr: '' });
        expect(steps(ran)).toEqual(STEPS);
        expect(runners(ran)).toEqual([folder]);
        expect(ran.calls.map(({ command }) => command)).toContain('pnpm --filter @ade/web build');
        expect(await readdir(path.join(base, 'tmp'))).toEqual([]);
    });

    it('WORKTREE-SETUP-06 runs pnpm through Corepack without enabling it', async () => {
        await node(bin, '24.22.1');
        const answers = pnpmBody('corepack', {});
        await program(path.join(bin, 'corepack'), `[ "$1" = pnpm ] || exit 9\nshift\n${answers}`);
        const ran = await setup();
        expect(ran).toMatchObject({ status: 0, stderr: '' });
        expect(steps(ran)).toEqual(STEPS);
        expect(runners(ran)).toEqual(['corepack']);
        expect(await readdir(path.join(base, 'tmp'))).toEqual([]);
    });

    it('WORKTREE-SETUP-06 judges pnpm by the version it uses inside the project', async () => {
        await node(bin, '24.22.3');
        const own = `if [ "$*" = --version ] && [ ! -f package.json ]; then echo 12.21.0; exit; fi`;
        await program(path.join(bin, 'pnpm'), `${own}\n${pnpmBody('bin', {})}`);
        const ran = await setup();
        expect(ran).toMatchObject({ status: 0, stderr: '' });
        expect(ran.stdout).toContain('Node.js v24.22.3, pnpm 10.33.0');
        expect(runners(ran)).toEqual(['bin']);
    });

    it('WORKTREE-SETUP-07 explains what to install when there is no usable pnpm', async () => {
        await node(bin, '24.22.1');
        await pnpm(bin, { version: '9.15.0' });
        const ran = await setup();
        expect(ran).toMatchObject({ status: 1, calls: [] });
        expect(ran.stderr).toContain('pnpm 10.33.0');
        expect(ran.stderr).toContain('https://pnpm.io/installation');
    });

    it.each([
        { os: 'Darwin', status: 0, used: ['homebrew/bin'] },
        { os: 'Linux', status: 1, used: [] },
    ])('WORKTREE-SETUP-08 looks in Homebrew only on macOS: $os', async ({ os: name, ...want }) => {
        await system(name);
        const homebrew = path.join(base, 'homebrew');
        await node(path.join(homebrew, 'bin'), '24.22.1');
        await pnpm(path.join(homebrew, 'bin'));
        const ran = await setup({ HOMEBREW_PREFIX: homebrew });
        expect(ran.status).toBe(want.status);
        expect(runners(ran)).toEqual(want.used);
    });
});
