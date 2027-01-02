import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import {
    appendFile,
    cp,
    mkdir,
    mkdtemp,
    readdir,
    symlink,
    readFile,
    realpath,
    rm,
    writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hostForChecks } from '../packages/adapters/qa-sandbox/testing/host.js';
import { AgentFiles } from '@ade/qa-agent-files';
import { projectKey } from '@ade/runtime';
import { lockOf, release, type Release } from '../packages/adapters/runtime/testing/release.js';
import releaseInfo from '../package.json' with { type: 'json' };

const cli = path.resolve('apps/cli/dist/index.js');
const manifest = JSON.stringify({ version: 1, excluded: [], defects: [] }, null, 4) + '\n';
let base: string;
let home: string;
let app: string;
let old: Release;
let next: Release;
beforeEach(async () => {
    base = await realpath(await mkdtemp(path.join(os.tmpdir(), 'ade project ')));
    home = path.join(base, 'home');
    app = path.join(base, 'app');
    await mkdir(app);
    old = await release(base, '0.7.0');
    next = await release(base, '0.7.1');
    git(app, 'init', '-q');
});
afterEach(() => rm(base, { recursive: true, force: true }));

function git(cwd: string, ...args: readonly string[]): string {
    const who = ['-c', 'user.name=t', '-c', 'user.email=t@example.test'];
    return execFileSync('git', [...who, ...args], { cwd, encoding: 'utf8' });
}
function ade(args: readonly string[], more: NodeJS.ProcessEnv = {}, cwd = app) {
    const env: NodeJS.ProcessEnv = { ...process.env, ADE_HOME: home };
    delete env['ADE_QA_HOME'];
    const { status, stdout, stderr } = spawnSync(process.execPath, [cli, ...args], {
        cwd,
        env: { ...env, ...more },
        encoding: 'utf8',
    });
    const value = (stdout === '' ? {} : JSON.parse(stdout)) as Record<string, unknown>;
    return { status, stderr, value };
}
async function write(files: Readonly<Record<string, string>>, root = app): Promise<void> {
    for (const [name, text] of Object.entries(files)) {
        await mkdir(path.dirname(path.join(root, name)), { recursive: true });
        await writeFile(path.join(root, name), text);
    }
}
async function everything(folder: string): Promise<Record<string, string>> {
    const found = await readdir(folder, { recursive: true, withFileTypes: true });
    const files = found
        .filter((entry) => entry.isFile())
        .map((entry) => path.join(entry.parentPath, entry.name))
        .filter((file) => !file.includes('/.git/'));
    const texts = files.map(async (file): Promise<[string, string]> => {
        return [path.relative(folder, file), await readFile(file, 'latin1')];
    });
    return Object.fromEntries(await Promise.all(texts));
}
const read = (name: string) => readFile(path.join(app, name), 'utf8');
const init = (...args: readonly string[]) =>
    ade(['project', 'init', '--archive', old.file, ...args]);

describe('bringing ADE into a project', () => {
    it('ADE-PROJECT-01 writes only into .ade, and nothing the second time', async () => {
        const own = {
            'AGENTS.md': '# 팀 규칙\n',
            'CLAUDE.md': '# Claude 규칙\n',
            '.claude/skills/ade-develop/SKILL.md': 'customized',
            '.agents/skills/ade-develop/SKILL.md': 'customized',
            'package.json': '{"name":"app"}',
        };
        await write(own);
        const first = init();
        expect(first).toMatchObject({ status: 0, value: { version: '0.7.0', ignored: [] } });
        const made = ['config.json', 'ade.mjs', 'ade.lock.json', '.gitignore', 'qa/agent.json'];
        const { created } = first.value as { created: string[] };
        expect(created.toSorted()).toEqual(made.map((name) => '.ade/' + name).toSorted());
        const after = await everything(app);
        expect(after).toMatchObject(
            Object.fromEntries(
                Object.entries(own).map(([k, v]) => [k, Buffer.from(v).toString('latin1')])
            )
        );
        expect(Object.keys(after)).toHaveLength(Object.keys(own).length + made.length);
        const { version, sha256 } = old;
        expect(JSON.parse(await read('.ade/config.json'))).toMatchObject({
            ade: { version, sha256 },
        });
        expect(init()).toMatchObject({ status: 0, value: { created: [], updated: [] } });
        expect(await everything(app)).toEqual(after);
    });
    it('ADE-PROJECT-01 ADE-PROJECT-04 lets a fresh clone run without ADE', () => {
        init();
        git(app, 'add', '.');
        git(app, 'commit', '-qm', 'ade');
        const clone = path.join(base, 'clone');
        git(app, 'clone', '-q', app, clone);
        const { PATH, HOME } = process.env;
        const env = { PATH, HOME, ADE_HOME: path.join(base, 'elsewhere'), ADE_ARCHIVE: old.file };
        const program = path.join(clone, '.ade/ade.mjs');
        const args = [program, '--version'];
        expect(execFileSync(process.execPath, args, { cwd: base, env, encoding: 'utf8' })).toBe(
            '0.7.0\n'
        );
        expect(git(clone, 'status', '--porcelain')).toBe('');
    });
    it('ADE-PROJECT-02 keeps what a project has set and written', async () => {
        const { sha256 } = old;
        const pin = { version: '0.6.0', file: 'x.tgz', sha256: 'b'.repeat(64), url: null };
        const config = {
            ade: { ...pin, search: ['.', '~/Downloads'], team: 1 },
            node: '24.22.1',
            own: { a: [1] },
        };
        const rules =
            '*\n!/.gitignore\n!/config.json\n!/qa/\n!/qa/agent.json\n!/qa/checks/\n!/qa/checks/a.mjs\n';
        await write({
            '.ade/config.json': JSON.stringify(config, null, 2),
            '.ade/.gitignore': rules,
            '.ade/qa/agent.json': manifest,
            '.ade/qa/checks/a.mjs': 'export default {};\n',
            '.ade/qa/checks/auth.mjs': 'secret',
        });
        const refused = init();
        expect(refused.status).toBe(1);
        expect(refused.stderr).toContain('ade project update');
        expect(await read('.ade/config.json')).toBe(JSON.stringify(config, null, 2));

        const updated = ade(['project', 'update', '--archive', old.file]);
        expect(updated.status).toBe(0);
        const expected = { version: '0.7.0', file: path.basename(old.file), sha256 };
        const text = await read('.ade/config.json');
        expect(JSON.parse(text)).toEqual({ ...config, ade: { ...config.ade, ...expected } });
        expect(text).toContain('\n  "ade"');
        expect(await read('.ade/.gitignore')).toBe(rules + '!/ade.lock.json\n!/ade.mjs\n');
        expect(await read('.ade/qa/checks/a.mjs')).toBe('export default {};\n');
        expect(updated.value).toMatchObject({ ignored: [{ file: '.ade/qa/checks/auth.mjs' }] });
        const status = ade(['project', 'status']);
        expect(status.value).toMatchObject({ checks: { checks: ['a'] } });
        expect(ade(['project', 'update']).value).toMatchObject({ created: [], updated: [] });
    });
    it('ADE-PROJECT-02 replaces an edited launcher only on request', async () => {
        init();
        await appendFile(path.join(app, '.ade/ade.mjs'), '// mine\n');
        const before = await everything(app);
        const refused = ade(['project', 'update', '--archive', next.file]);
        expect(refused.status).toBe(1);
        expect(refused.stderr).toContain('--replace');
        expect(await everything(app)).toEqual(before);
        const args = ['project', 'update', '--archive', next.file, '--replace'];
        expect(ade(args)).toMatchObject({ status: 0 });
        expect(await read('.ade/ade.mjs')).not.toContain('// mine');
        const kept = await everything(path.join(home, 'projects', projectKey(app), 'backups'));
        expect(Object.values(kept).join('')).toContain('// mine');
    });
    it('ADE-PROJECT-03 tells which rule of the project hides .ade', async () => {
        await write({ '.gitignore': '.ade/\n' });
        const result = init();
        expect(result.status).toBe(0);
        expect(result.stderr).toContain('.gitignore:1:.ade/');
        expect(await read('.gitignore')).toBe('.ade/\n');
    });
    it('ADE-PROJECT-17 pins a new version only after it was installed', async () => {
        init();
        const before = await everything(app);
        const integrity = 'sha512-' + Buffer.alloc(64).toString('base64');
        const dependencies = { 'ade-not-there': '1.0.0' };
        const resolved = 'http://127.0.0.1:9/x.tgz';
        const packages = {
            'node_modules/ade-not-there': { version: '1.0.0', resolved, integrity },
        };
        const lock = lockOf('0.7.2', packages, dependencies);
        const broken = await release(base, '0.7.2', { dependencies, lock });
        const env = { npm_config_fetch_retries: '0', npm_config_cache: path.join(base, 'cache') };
        expect(ade(['project', 'update', '--archive', broken.file], env).status).toBe(1);
        expect(await everything(app)).toEqual(before);
        const result = ade(['project', 'update', '--archive', next.file]);
        expect(result).toMatchObject({ status: 0, value: { version: '0.7.1' } });
        const installed = await readdir(path.join(home, 'runtime'));
        expect(installed.toSorted()).toEqual(['0.7.0', '0.7.1']);
    });
    it('ADE-PROJECT-02 refuses files that are no archive of ADE', async () => {
        await write({ 'x.tgz': 'text' });
        const before = await everything(app);
        for (const args of [[], ['--archive', 'x.tgz'], ['--archive', 'none.tgz']])
            expect(ade(['project', 'init', ...args]).status).toBe(1);
        expect(await everything(app)).toEqual(before);
    });
});

describe('work that a project has already', () => {
    it('ADE-PROJECT-02 imports nothing over reasons and shared modules', async () => {
        const agent = path.join(base, 'agent');
        await write({ 'agent.json': manifest, 'checks/theirs.mjs': '//\n' }, agent);
        const excluded = [{ criterion: 'A-01', reason: '사람이 본다' }];
        await write({
            '.ade/qa/agent.json': JSON.stringify({ version: 1, excluded, defects: [] }),
            '.ade/qa/lib/mine.mjs': 'export {};\n',
        });
        const before = await everything(app);
        const refused = init('--from', agent, '--no-install');
        expect(refused.status).toBe(1);
        expect(refused.stderr).toContain('.ade/qa');
        expect(await everything(app)).toEqual(before);
        await rm(path.join(app, '.ade'), { recursive: true });
        expect(init('--no-install').status).toBe(0);
        const args = ['project', 'update', '--from', agent, '--no-install', '--archive', old.file];
        expect(ade(args).status).toBe(0);
        expect(await read('.ade/qa/checks/theirs.mjs')).toBe('//\n');
    });
    it('ADE-PROJECT-02 keeps the originals of a folder without rules in Git', async () => {
        await write({ '.ade/qa/agent.json': manifest, '.ade/qa/checks/a.mjs': '//\n' });
        expect(init('--no-install')).toMatchObject({ status: 0, value: { ignored: [] } });
        expect(git(app, 'ls-files', '-o', '--exclude-standard')).toContain('.ade/qa/checks/a.mjs');
    });
    it('ADE-PROJECT-02 names an archive of the project by its place and questions the address', async () => {
        await mkdir(path.join(app, 'vendor'));
        for (const { file } of [old, next])
            await cp(file, path.join(app, 'vendor', path.basename(file)));
        const place = (file: string) => 'vendor/' + path.basename(file);
        expect(ade(['project', 'init', '--archive', place(old.file)]).value).toMatchObject({
            urlToCheck: false,
        });
        const config = JSON.parse(await read('.ade/config.json')) as { ade: { file: string } };
        expect(config.ade.file).toBe(place(old.file));
        const url = 'https://example.test/0.7.0.tgz';
        const text = JSON.stringify({ ade: { ...config.ade, url } });
        await write({ '.ade/config.json': text });
        const updated = ade(['project', 'update', '--archive', place(next.file)]);
        expect(updated).toMatchObject({ status: 0, value: { urlToCheck: true } });
        expect(updated.stderr).toContain('ade.url');
        expect(updated.stderr).not.toContain(url);
        expect(JSON.parse(await read('.ade/config.json'))).toMatchObject({
            ade: { file: place(next.file), url },
        });
        // Another computer has the clone, and nothing else.
        const env = { ADE_HOME: path.join(base, 'elsewhere') };
        const args = [path.join(app, '.ade/ade.mjs'), '--version'];
        const { PATH, HOME } = process.env;
        const options = { cwd: base, env: { PATH, HOME, ...env }, encoding: 'utf8' } as const;
        expect(execFileSync(process.execPath, args, options)).toBe('0.7.1\n');
    });
    it('ADE-PROJECT-11 takes over what was registered until the project left 0.6.0', async () => {
        const before = await release(base, '0.6.0');
        const agents = new AgentFiles({ home: path.join(home, 'qa-agents'), guide: '' });
        const place = { project: app };
        const register = async (text: string, registeredAt: number) => {
            const about = { version: 1, excluded: [], defects: [] } as const;
            await agents.write(place, new Map([['checks/a.mjs', text]]), about);
            const { id } = await agents.seal(place);
            const check = {
                card: {
                    id: 'entry-shown',
                    title: '추가한 할 일',
                    covers: ['TODO-01'],
                    risk: '할 일을 잃어버린다',
                    start: '/todos',
                    role: 'guest',
                    evidence: [{ criterion: 'TODO-01', quote: '목록에 보인다' }],
                    reads: [],
                    accepts: [{ name: '보임', seen: 1 }],
                    rejects: [{ name: '없음', seen: 0, breaks: 'TODO-01' }],
                    faults: [
                        {
                            kind: 'page',
                            name: '숨김',
                            breaks: 'TODO-01',
                            css: 'li',
                            change: { to: 'removed' },
                        },
                    ],
                },
                module: 'b'.repeat(24),
                basis: { statements: {}, code: {}, files: {} },
                proof: 'proven',
                provenAt: 1,
            };
            const registration = { version: 1, id, registeredAt, manifest: about, checks: [check] };
            await agents.register(place, registration as never);
            return id;
        };
        await register('// 1\n', 1);
        const first = ade(['project', 'init', '--no-install', '--archive', before.file]);
        expect(first.status).toBe(0);
        const later = await register('// 2\n', 2);
        const old6 = await everything(path.join(home, 'qa-agents'));
        const args = ['project', 'update', '--no-install', '--archive', old.file];
        expect(ade(args).status).toBe(0);
        const root = path.join(home, 'projects', projectKey(app));
        expect(await readdir(path.join(root, 'versions'))).toEqual([later]);
        expect(await everything(path.join(home, 'qa-agents'))).toEqual(old6);
        expect(ade(['project', 'save']).status).toBe(0);
        expect(await read('.ade/qa/checks/a.mjs')).toBe('// 2\n');
    });
});

function alive(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
}
describe('ending in the middle of a run', () => {
    const service = `
        import { writeFileSync } from 'node:fs';
        process.on('SIGTERM', () => {});
        process.on('SIGINT', () => {});
        const about = { pid: process.pid, folder: process.env.ADE_APP_DIR };
        writeFileSync(process.env.ADE_SEEN, JSON.stringify(about));
        setInterval(() => {}, 1000);
    `;
    it.each([
        ['a closed terminal', ['SIGHUP']],
        ['a second Ctrl+C', ['SIGINT', 'SIGINT']],
    ] as const)('ADE-PROJECT-16 leaves no service behind after %s', async (_name, signals) => {
        init('--no-install');
        const config = JSON.parse(await read('.ade/config.json')) as object;
        const more = { ...config, app: { command: ['node', 'service.mjs'] } };
        await write({
            '.ade/config.json': JSON.stringify(more),
            '.ade/qa/checks/a.mjs': '//\n',
            'service.mjs': service,
        });
        await appendFile(path.join(app, '.ade/.gitignore'), '!/qa/checks/a.mjs\n');
        const seen = path.join(base, 'seen.json');
        const child = spawn(process.execPath, [cli, 'project', 'qa'], {
            cwd: app,
            env: { ...process.env, ADE_HOME: home, ADE_SEEN: seen },
            stdio: 'ignore',
        });
        const ended = new Promise((resolve) =>
            child.once('exit', (_code, signal) => {
                resolve(signal);
            })
        );
        await expect.poll(() => existsSync(seen), { timeout: 20_000 }).toBe(true);
        const about = JSON.parse(await readFile(seen, 'utf8')) as {
            pid: number;
            folder: string;
        };
        for (const signal of signals) {
            child.kill(signal);
            await new Promise((resolve) => setTimeout(resolve, 300));
        }
        expect(await ended).toBe(signals[0]);
        await expect.poll(() => alive(about.pid)).toBe(false);
        expect(existsSync(about.folder)).toBe(false);
    });
});

const spec = `---
id: FLOW
title: 예약
status: ready
route: /flow
roles: [guest]
code: [flow.ts]
---

# 예약

## 목적

예약을 본다.

## 인수 조건

### FLOW-01 시간이 보인다

- 검증: unit
- 조작: 연다.
- 기대: 시간이 보인다.
`;
describe('data of a project', () => {
    it('ADE-PROJECT-10 separates two projects with the same name', async () => {
        const other = path.join(base, 'more/app');
        await write({ 'docs/specs/flow.md': spec, 'flow.ts': 'export {};\n' });
        await cp(app, other, { recursive: true });
        for (const project of [app, other]) {
            const run = (...args: readonly string[]) => ade(args, {}, project);
            expect(run('project', 'init', '--archive', old.file).status).toBe(0);
            const before = await everything(project);
            expect(run('runs')).toMatchObject({ status: 0, value: [] });
            expect(run('qa', 'setup').status).toBe(0);
            expect(await everything(project)).toEqual(before);
            const own = await readdir(path.join(home, 'projects', projectKey(project)));
            expect(own).toEqual(expect.arrayContaining(['data', 'draft', 'brief']));
        }
        expect(await readdir(path.join(home, 'projects'))).toHaveLength(2);
    });
    it('ADE-PROJECT-18 shows versions, state and places without writing', async () => {
        init();
        const before = [await everything(app), await everything(home)];
        const { status, value } = ade(['project', 'status']);
        expect(status).toBe(0);
        const root = path.join(home, 'projects', projectKey(app));
        expect(value).toMatchObject({
            version: releaseInfo.version,
            project: app,
            pinned: { version: '0.7.0', state: 'ready', sha256: old.sha256 },
            checks: { checks: [], registered: 'none' },
            paths: {
                draft: path.join(root, 'draft'),
                versions: path.join(root, 'versions'),
                runs: path.join(root, 'runs'),
                data: path.join(root, 'data'),
                lastRun: null,
            },
        });
        expect([await everything(app), await everything(home)]).toEqual(before);
    });
    it('ADE-PROJECT-19 leaves projects without a pinned version as they were', async () => {
        await write({ 'docs/specs/flow.md': spec, 'flow.ts': 'export {};\n' });
        expect(ade(['runs']).status).toBe(0);
        expect(await readdir(path.join(app, '.ade'))).toContain('ade.sqlite');
        expect(ade(['qa', 'check']).value).toMatchObject({ counts: { specs: 1 } });
        init();
        const chosen = path.join(base, 'chosen');
        expect(ade(['--data-dir', chosen, 'runs']).status).toBe(0);
        expect(await readdir(chosen)).toContain('ade.sqlite');
        const agents = path.join(base, 'agents');
        expect(ade(['qa', 'setup'], { ADE_QA_HOME: agents }).status).toBe(0);
        expect(await readdir(agents)).toEqual([projectKey(app)]);
    });
});

const cmd = (...args: string[]) => ade(['project', 'onboard', '--project', app, ...args], {}, base);
describe('project onboarding', () => {
    const skill = '.agents/skills/ade-develop';
    it('ADE-ONBOARD-01 checks pinning and applies a common workflow on request', async () => {
        const own = {
            'package.json': '{}',
            'ui/tsconfig.json': '{"compilerOptions":{"strict":true}}',
            'CLAUDE.md': 'keep',
            '.ade/develop.md': 'our rules',
            [skill + '/scripts/own.py']: 'custom',
        };
        await write(own);
        await mkdir(path.join(app, '.claude/skills'), { recursive: true });
        await symlink(
            '../../.agents/skills/ade-develop',
            path.join(app, '.claude/skills/ade-develop')
        );
        expect(init('--no-install').stderr).toContain('project onboard');
        expect(cmd('--check').status).toBe(1);
        expect(existsSync(path.join(app, skill, 'SKILL.md'))).toBe(false);
        const updated = ade([
            'project',
            'update',
            '--archive',
            next.file,
            '--no-install',
            '--onboard',
        ]);
        expect(updated.status, updated.stderr).toBe(0);
        expect(updated.value).toMatchObject({ onboarding: { configured: true } });
        expect(await read(skill + '/SKILL.md')).toContain('project onboard');
        expect(await everything(app)).toMatchObject(own);
        expect(cmd('--check')).toMatchObject({ status: 0, value: { files: [], configured: true } });
    });
    it('ADE-ONBOARD-04 rejects local edits and links before writing', async () => {
        await write({ [skill + '/SKILL.md']: 'mine' });
        expect(cmd().status).toBe(1);
        expect(await read(skill + '/SKILL.md')).toBe('mine');
        await rm(path.join(app, '.agents'), { recursive: true });
        await mkdir(path.join(app, '.ade'));
        await symlink(base, path.join(app, '.ade/browser-qa'));
        expect(cmd().status).toBe(1);
        expect(existsSync(path.join(app, '.agents'))).toBe(false);
    });
    it('ADE-ONBOARD-03 calls out a nested UI without screen specifications', async () => {
        await write({ 'ui/package.json': '{"dependencies":{"react":"19"}}' });
        expect(cmd('--check')).toMatchObject({
            status: 1,
            value: { tasks: ['document-screens', 'complete-develop'], configured: false },
        });
        expect(existsSync(path.join(app, '.ade'))).toBe(false);
    });
    const confined = it.skipIf(hostForChecks() !== 'works');
    const page = '/help/map.html';
    const doc = 'docs/map.html';
    const testFile = 'tests/e2e/map.spec.ts';
    const rule = { id: 'FLOW', route: page, document: doc, test: testFile };
    const declaration = (item = rule) => JSON.stringify({ version: 1, offlineScreens: [item] });
    const offline = {
        '.ade/develop.md': 'our rules',
        '.ade/onboard.json': declaration(),
        'docs/specs/flow.md': spec.replace('/flow', page).replace('검증: unit', '검증: e2e'),
        'flow.ts': 'export {};',
        [doc]: '<h1>Map</h1>',
        [testFile]: "test('FLOW-01 opens', async () => {});",
    };
    it('ADE-ONBOARD-05 separates offline documents with active E2E evidence', async () => {
        await write(offline);
        expect(cmd().value).toMatchObject({ configured: true, routes: [], offlineScreens: [rule] });
        const before = await everything(app);
        expect(cmd('--check')).toMatchObject({
            status: 0,
            value: { tasks: [], browser: { status: 'absent' }, evidence: { missing: [] } },
        });
        expect(await everything(app)).toEqual(before);
        await write({ '.ade/.gitignore': 'onboard.json\n' });
        expect(cmd('--check').value).toMatchObject({ tasks: ['review-ignored'] });
    });
    it.each([
        { [testFile]: "test.skip('FLOW-01 opens', async () => {});" },
        { [testFile]: "test('FLOW-02 wrong', async () => {});" },
        { [doc]: '' },
        { '.ade/onboard.json': declaration({ ...rule, document: '../map.html' }) },
        { '.ade/onboard.json': declaration({ ...rule, test: '/tmp/map.spec.ts' }) },
        { '.ade/onboard.json': declaration({ ...rule, route: '/another.html' }) },
        { '.ade/onboard.json': declaration({ ...rule, id: 'UNKNOWN' }) },
        { '.ade/onboard.json': declaration({ ...rule, document: 'absent.html' }) },
    ])('ADE-ONBOARD-05 refuses invalid offline evidence before writing %#', async (changes) => {
        await write({ ...offline, ...changes });
        const before = await everything(app);
        expect(cmd().status).toBe(1);
        expect(await everything(app)).toEqual(before);
    });
    it('ADE-ONBOARD-05 refuses linked documents', async () => {
        await write({
            ...offline,
            '.ade/onboard.json': declaration({ ...rule, document: 'link/map.html' }),
        });
        await symlink(path.join(app, 'docs'), path.join(app, 'link'));
        expect(cmd('--check').status).toBe(1);
    });
    it.each([
        '/../map.html',
        '//host/map.html',
        '/a/./map.html',
        '/%2e%2e/map.html',
        '/map.html?x=1',
    ])('ADE-ONBOARD-05 does not suggest unsafe addresses %s', async (route) => {
        await write({
            'docs/specs/flow.md': spec.replace('/flow', route),
            'flow.ts': 'export {};',
        });
        expect(cmd('--check')).toMatchObject({
            status: 1,
            value: { routes: [], configured: false },
        });
    });
    confined(
        'ADE-ONBOARD-05 retains hosted HTML while omitting offline HTML from starters',
        async () => {
            await write({
                ...offline,
                'docs/specs/live.md': spec
                    .replaceAll('FLOW', 'LIVE')
                    .replace('/flow', '/live.html'),
            });
            const { value } = cmd();
            expect(value).toMatchObject({
                routes: ['/live.html'],
                browser: { starts: ['/live.html'] },
            });
            expect(value['tasks']).toContain('author-browser-qa');
        }
    );
    confined('ADE-ONBOARD-03 refuses to count a broken check as coverage', async () => {
        await write({
            '.ade/qa/agent.json': manifest,
            '.ade/qa/checks/empty.mjs': 'export default {};',
            'docs/specs/flow.md': spec.replace('검증: unit', '검증: e2e'),
            'flow.ts': 'export {}',
        });
        expect(cmd('--check')).toMatchObject({
            status: 1,
            value: { evidence: { invalid: true, missing: ['FLOW-01'], checks: [] } },
        });
    });
    confined(
        'ADE-ONBOARD-05 still flags missing hosted screens even with another offline page',
        async () => {
            const card =
                "export default {version:1,starts:['/'],allow:{steps:['reload'],paths:['/']},invariants:[{id:'demo',title:'demo'}],observe(){},actions(){return []},judge(){}}";
            await write({
                ...offline,
                'docs/specs/live.md': spec
                    .replaceAll('FLOW', 'LIVE')
                    .replace('/flow', '/live.html'),
                '.ade/browser-qa/index.mjs': card,
            });
            expect(cmd('--check').value['tasks']).toContain('review-routes');
        }
    );
    confined(
        'ADE-ONBOARD-03 distinguishes starters from application rules and keeps the settings',
        async () => {
            await write({
                'docs/specs/flow.md': spec,
                'flow.ts': 'export {};',
                'ui/eslint.config.js': 'keep',
            });
            const before = await everything(app);
            expect(cmd('--check')).toMatchObject({ status: 1, value: { routes: ['/flow'] } });
            expect(await everything(app)).toEqual(before);
            const created = cmd();
            expect(created.status, created.stderr).toBe(0);
            expect(created.value).toMatchObject({
                browser: { status: 'starter' },
                tasks: ['author-e2e', 'author-browser-qa', 'complete-develop'],
                configured: false,
            });
            const first = await read('.ade/browser-qa/index.mjs');
            await write({
                '.ade/browser-qa/index.mjs': first.replaceAll(
                    'ade-starter-visible',
                    'flow-visible'
                ),
            });
            expect(cmd()).toMatchObject({
                status: 0,
                value: {
                    browser: { status: 'validated' },
                    files: [],
                    tasks: ['author-e2e', 'complete-develop'],
                },
            });
            expect(await read('ui/eslint.config.js')).toBe('keep');
        }
    );
    confined(
        'ADE-ONBOARD-04 only installs validated modules and allows exact Git names',
        async () => {
            const dir = path.join(base, 'modules');
            const flag = ['--browser-source', dir];
            const card =
                "export default {version:1,starts:['/'],allow:{steps:['reload'],paths:['/']},invariants:[{id:'demo',title:'demo'}],observe(){},judge(){}}";
            await write({ 'index.mjs': card }, dir);
            expect(cmd(...flag).status).toBe(1);
            expect(existsSync(path.join(app, '.ade'))).toBe(false);
            await write(
                {
                    'index.mjs': card.replace('judge()', 'actions(){return []},judge()'),
                    'lib/demo.mjs': 'export const x=1;',
                },
                dir
            );
            expect(cmd(...flag)).toMatchObject({
                status: 0,
                value: { browser: { status: 'validated' }, ignored: [] },
            });
            expect(cmd(...flag)).toMatchObject({ status: 0, value: { files: [] } });
            const hidden = '.ade/browser-qa/lib/token.mjs';
            await write({ [hidden]: 'ignored' });
            expect(git(app, 'check-ignore', hidden).trim()).toBe(hidden);
            expect(cmd('--check').value).toMatchObject({ configured: false, ignored: [hidden] });
            await write({ 'index.mjs': 'changed' }, dir);
            expect(cmd(...flag).status).toBe(1);
            expect(await read('.ade/browser-qa/index.mjs')).toContain('actions');
        }
    );
});
