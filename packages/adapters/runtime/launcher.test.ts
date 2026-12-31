import { spawn, spawnSync } from 'node:child_process';
import {
    appendFile,
    copyFile,
    mkdir,
    mkdtemp,
    readdir,
    readFile,
    realpath,
    rename,
    rm,
    symlink,
    writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { compareVersions, placesOf, projectKey, readPin } from './launcher.js';
import { lockOf, release, type Release } from './testing/release.js';

const launcher = path.resolve('packages/adapters/runtime/dist/launcher.js');
let base: string;
let home: string;
let archives: string;
beforeEach(async () => {
    base = await realpath(await mkdtemp(path.join(os.tmpdir(), 'ade launcher ')));
    home = path.join(base, 'home');
    archives = path.join(base, 'archives');
    await mkdir(archives);
});
afterEach(() => rm(base, { recursive: true, force: true }));

interface Ended {
    readonly code: number | null;
    readonly stdout: string;
    readonly stderr: string;
}
interface Start {
    readonly cwd?: string;
    readonly env?: NodeJS.ProcessEnv;
}
function start(project: string, args: readonly string[], options: Start = {}): Promise<Ended> {
    const { cwd = project, env = {} } = options;
    // Nothing of the computer that runs the tests may help.
    const { PATH, HOME, TMPDIR } = process.env;
    const child = spawn(process.execPath, [path.join(project, '.ade/ade.mjs'), ...args], {
        cwd,
        env: { PATH, HOME, TMPDIR, ADE_HOME: home, ...env },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (data) => (stdout += String(data)));
    child.stderr.on('data', (data) => (stderr += String(data)));
    return new Promise((resolve) => {
        child.on('close', (code) => {
            resolve({ code, stdout, stderr });
        });
    });
}
async function projectOf(name: string, { version, sha256, lock }: Release, more: object = {}) {
    const project = path.join(base, name);
    await mkdir(path.join(project, '.ade'), { recursive: true });
    await copyFile(launcher, path.join(project, '.ade/ade.mjs'));
    const ade = { version, sha256, file: `auto-develop-everything-${version}.tgz`, ...more };
    const config = { ade: { url: null, search: ['../archives'], ...ade }, node: '20.0.0' };
    await writeFile(path.join(project, '.ade/config.json'), JSON.stringify(config));
    await writeFile(path.join(project, '.ade/ade.lock.json'), lock);
    return project;
}
const runtimes = () => readdir(path.join(home, 'runtime')).catch(() => []);
const said = (ended: Ended) => JSON.parse(ended.stdout) as Record<string, unknown>;

describe('installing', () => {
    it('ADE-PROJECT-04 installs the pinned version once and then needs no archive', async () => {
        const app = await projectOf('app', await release(archives, '0.7.0'));
        const first = await start(app, ['--version']);
        expect(first).toMatchObject({ code: 0, stdout: '0.7.0\n' });
        expect(first.stderr).toContain('설치합니다');
        expect(await runtimes()).toEqual(['0.7.0']);
        await rm(archives, { recursive: true });
        const second = await start(app, ['--version'], { env: { PATH: '/nowhere' } });
        expect(second).toEqual({ code: 0, stdout: '0.7.0\n', stderr: '' });
    });
    it('ADE-PROJECT-04 installs once when two commands start together', async () => {
        const app = await projectOf('app', await release(archives, '0.7.0'));
        const both = await Promise.all([start(app, ['--version']), start(app, ['--version'])]);
        expect(both.map(({ code, stdout }) => [code, stdout])).toEqual([
            [0, '0.7.0\n'],
            [0, '0.7.0\n'],
        ]);
        expect(both.filter(({ stderr }) => stderr.includes('설치합니다'))).toHaveLength(1);
        expect(await runtimes()).toEqual(['0.7.0']);
    });
    it('ADE-PROJECT-22 survives the lock of a killed installation', async () => {
        const app = await projectOf('app', await release(archives, '0.7.0'));
        const runtime = path.join(home, 'runtime');
        const ended = spawnSync(process.execPath, ['--version']);
        const [gone, own] = [String(ended.pid), String(process.pid)];
        const abandoned = path.join(runtime, `.staging-${gone}-0.7.0-x`);
        const working = path.join(runtime, `.staging-${own}-0.7.0-y`);
        for (const folder of [abandoned, working]) await mkdir(folder, { recursive: true });
        await writeFile(path.join(runtime, '.lock-0.7.0'), gone);
        const all = await Promise.all([1, 2, 3, 4, 5, 6].map(() => start(app, ['--version'])));
        for (const each of all) expect(each).toMatchObject({ code: 0, stdout: '0.7.0\n' });
        // The other one belongs to a process that is still there.
        const left = await runtimes();
        expect(left.toSorted()).toEqual([path.basename(working), '0.7.0']);
    });
    it('ADE-PROJECT-05 keeps two versions side by side', async () => {
        const one = await projectOf('one', await release(archives, '0.6.0'));
        const other = await projectOf('other', await release(archives, '0.7.0'));
        for (const [project, version] of [
            [one, '0.6.0'],
            [other, '0.7.0'],
            [one, '0.6.0'],
        ] as const)
            expect(await start(project, ['--version'])).toMatchObject({ stdout: version + '\n' });
        expect(await runtimes()).toEqual(['0.6.0', '0.7.0']);
    });
});

describe('archives that cannot be trusted', () => {
    it('ADE-PROJECT-06 tells where a missing archive was looked for', async () => {
        const app = await projectOf('app', await release(archives, '0.7.0'));
        await rm(archives, { recursive: true });
        const ended = await start(app, ['--version']);
        expect(ended).toMatchObject({ code: 1, stdout: '' });
        expect(ended.stderr).toContain(path.join(archives, 'auto-develop-everything-0.7.0.tgz'));
        expect(ended.stderr).toContain(path.join(home, 'archives'));
        expect(ended.stderr).toContain('ADE_ARCHIVE');
    });
    it('ADE-PROJECT-06 refuses an archive that was named but differs', async () => {
        const good = await release(archives, '0.7.0');
        const app = await projectOf('app', good);
        const wrong = path.join(base, 'wrong.tgz');
        await writeFile(wrong, 'something else');
        const ended = await start(app, ['--version'], { env: { ADE_ARCHIVE: wrong } });
        expect(ended).toMatchObject({ code: 1, stdout: '' });
        expect(ended.stderr).toContain(good.sha256);
        expect(ended.stderr).toContain(wrong);
        expect(await runtimes()).toEqual([]);
    });
    it('ADE-PROJECT-06 goes on to an intact archive after a damaged one', async () => {
        const good = await release(archives, '0.7.0');
        const app = await projectOf('app', good, { search: ['.ade', '../archives'] });
        await writeFile(path.join(app, '.ade', path.basename(good.file)), 'cut off');
        expect(await start(app, ['--version'])).toMatchObject({ code: 0, stdout: '0.7.0\n' });
    });
    it('ADE-PROJECT-06 refuses an archive that holds another version', async () => {
        const other = await release(archives, '0.8.0');
        await rename(other.file, path.join(archives, 'auto-develop-everything-0.7.0.tgz'));
        const app = await projectOf('app', { ...other, version: '0.7.0' });
        const ended = await start(app, ['--version']);
        expect(ended.code).toBe(1);
        expect(ended.stderr).toContain('파일 0.8.0');
        expect(await runtimes()).toEqual([]);
    });
    it('ADE-PROJECT-06 refuses dependencies without integrity', async () => {
        const good = await release(archives, '0.7.0');
        const loose = lockOf('0.7.0', { 'node_modules/zod': { version: '4.0.0' } });
        const app = await projectOf('app', { ...good, lock: loose });
        const ended = await start(app, ['--version']);
        expect(ended.code).toBe(1);
        expect(ended.stderr).toContain('node_modules/zod');
        expect(await runtimes()).toEqual([]);
    });
});

const program = () => path.join(home, 'runtime/0.7.0/cli/index.js');
describe('what is installed already', () => {
    it('ADE-PROJECT-07 sets a damaged version aside and installs it again', async () => {
        const app = await projectOf('app', await release(archives, '0.7.0'));
        await start(app, ['--version']);
        await appendFile(program(), '// changed\n');
        const ended = await start(app, ['--version']);
        expect(ended).toMatchObject({ code: 0, stdout: '0.7.0\n' });
        const [aside] = await readdir(path.join(home, 'runtime/.damaged'));
        const old = path.join(home, 'runtime/.damaged', aside!, 'cli/index.js');
        expect(await readFile(old, 'utf8')).toContain('// changed');
        expect(await readFile(program(), 'utf8')).not.toContain('// changed');
    });
    it('ADE-PROJECT-07 leaves a damaged version alone without an archive', async () => {
        const app = await projectOf('app', await release(archives, '0.7.0'));
        await start(app, ['--version']);
        await appendFile(program(), '// changed\n');
        await rm(archives, { recursive: true });
        const ended = await start(app, ['--version']);
        expect(ended).toMatchObject({ code: 1, stdout: '' });
        expect(ended.stderr).toContain('설치할 때와 다릅니다');
        expect(await readFile(program(), 'utf8')).toContain('// changed');
    });
    it('ADE-PROJECT-08 does not replace the same version from another archive', async () => {
        const first = await projectOf('first', await release(archives, '0.7.0'));
        await start(first, ['--version']);
        const before = await readFile(program(), 'utf8');
        const again = await release(archives, '0.7.0', { note: 'built again' });
        const second = await projectOf('second', again);
        const ended = await start(second, ['--version']);
        expect(ended.code).toBe(1);
        expect(ended.stderr).toContain(path.join(home, 'runtime/0.7.0'));
        expect(await readFile(program(), 'utf8')).toBe(before);
        expect(await start(first, ['--version'])).toMatchObject({ code: 0 });
    });
    it('ADE-PROJECT-09 leaves nothing behind when the dependencies cannot be had', async () => {
        const old = await projectOf('old', await release(archives, '0.6.0'));
        await start(old, ['--version']);
        const dependencies = { 'ade-not-there': '1.0.0' };
        const integrity = 'sha512-' + Buffer.alloc(64).toString('base64');
        const resolved = 'http://127.0.0.1:9/ade-not-there-1.0.0.tgz';
        const packages = {
            'node_modules/ade-not-there': { version: '1.0.0', resolved, integrity },
        };
        const lock = lockOf('0.7.0', packages, dependencies);
        const app = await projectOf(
            'app',
            await release(archives, '0.7.0', { dependencies, lock })
        );
        const env = { npm_config_fetch_retries: '0', npm_config_cache: path.join(base, 'cache') };
        const ended = await start(app, ['--version'], { env });
        expect(ended).toMatchObject({ code: 1, stdout: '' });
        expect(ended.stderr).toContain('npm 실행에 실패');
        expect(await runtimes()).toEqual(['0.6.0']);
        expect(await start(old, ['--version'])).toMatchObject({ code: 0, stdout: '0.6.0\n' });
    });
});

describe('starting the command', () => {
    it('ADE-PROJECT-10 works on its own project from any folder', async () => {
        const app = await projectOf('app', await release(archives, '0.7.0'));
        const inner = path.join(app, 'src');
        await mkdir(inner);
        const data = path.join(home, 'projects', projectKey(app), 'data');
        for (const cwd of [app, inner, base]) {
            const ended = await start(app, ['qa', 'check', '--project', '.'], { cwd });
            expect(said(ended)).toEqual({
                version: '0.7.0',
                args: ['--data-dir', data, 'qa', 'check', '--project', '.'],
                cwd: app,
                home,
                agents: null,
            });
        }
        const chosen = await start(app, ['--data-dir', '/tmp/x', 'runs']);
        expect(said(chosen)).toMatchObject({ args: ['--data-dir', '/tmp/x', 'runs'] });
    });
    it('ADE-PROJECT-10 uses the real place of a project behind a link', async () => {
        const app = await projectOf('app', await release(archives, '0.7.0'));
        const link = path.join(base, 'link');
        await symlink(app, link);
        expect(said(await start(link, ['runs']))).toEqual(said(await start(app, ['runs'])));
    });
    it('ADE-PROJECT-10 refuses another project', async () => {
        const good = await release(archives, '0.7.0');
        const app = await projectOf('app', good);
        const other = await projectOf('other', good);
        for (const given of [['--project', other], ['--project=../other']]) {
            const ended = await start(app, ['qa', 'check', ...given]);
            expect(ended).toMatchObject({ code: 1, stdout: '' });
            expect(ended.stderr).toContain(other);
        }
        expect(await start(app, ['qa', 'check', '--project', app])).toMatchObject({ code: 0 });
    });
    it('ADE-PROJECT-21 explains that an old version has no commands for projects', async () => {
        const app = await projectOf('app', await release(archives, '0.6.0'));
        for (const args of [
            ['project', 'qa'],
            ['--progress', 'project', 'status'],
        ]) {
            const ended = await start(app, args);
            expect(ended).toMatchObject({ code: 1, stdout: '' });
            expect(ended.stderr).toContain('ADE 0.6.0에는 ade project 명령이 없습니다');
            expect(ended.stderr).toContain('ade project update --archive');
        }
        expect(await start(app, ['--version'])).toMatchObject({ code: 0, stdout: '0.6.0\n' });
        const check = said(await start(app, ['qa', 'check']));
        expect(check).toMatchObject({ version: '0.6.0', agents: path.join(home, 'qa-agents') });
        const own = await start(app, ['runs'], { env: { ADE_QA_HOME: '/tmp/agents' } });
        expect(said(own)).toMatchObject({ agents: '/tmp/agents' });
    });
    it('ADE-PROJECT-04 refuses a Node that is too old for the project', async () => {
        const app = await projectOf('app', await release(archives, '0.7.0'));
        const file = path.join(app, '.ade/config.json');
        const text = await readFile(file, 'utf8');
        await writeFile(file, text.replace('20.0.0', '99.0.0'));
        const ended = await start(app, ['--version']);
        expect(ended.code).toBe(1);
        expect(ended.stderr).toContain('Node.js 99.0.0 이상');
    });
});

it('ADE-PROJECT-04 uses nothing but Node', async () => {
    const text = await readFile(launcher, 'utf8');
    const names = [...text.matchAll(/^import .* from '([^']+)'/gmu)].map(([, name]) => name);
    expect(names.length).toBeGreaterThan(0);
    expect(names.every((name) => name!.startsWith('node:'))).toBe(true);
});
it('ADE-PROJECT-04 reads the places that a project names', () => {
    const search = ['.ade', '.', '~/.ade/packages', '../ade/dist', '/opt/x.tgz'];
    const ade = { version: '0.6.0', file: 'a.tgz', sha256: 'A'.repeat(64), url: null, search };
    const pin = readPin({ ade });
    expect(pin).toMatchObject({ url: undefined, sha256: 'a'.repeat(64) });
    expect(placesOf({ home: '/h', project: '/w/app', pin })).toEqual([
        '/w/app/a.tgz',
        '/w/app/.ade/a.tgz',
        path.join(os.homedir(), '.ade/packages/a.tgz'),
        '/w/ade/dist/a.tgz',
        '/opt/x.tgz',
        `/h/archives/${'a'.repeat(64)}.tgz`,
        '/h/archives/a.tgz',
    ]);
    expect(() => readPin({ ade: { ...ade, sha256: 'x' } })).toThrow('ade.sha256');
});
it.each([
    ['0.6.0', '0.7.0', -1],
    ['0.10.0', '0.9.9', 1],
    ['>=24.22.1', 'v24.22.1', 0],
    ['24', '24.0.0', 0],
])('ADE-PROJECT-21 compares %s with %s', (one, other, expected) => {
    expect(Math.sign(compareVersions(one, other))).toBe(expected);
});
