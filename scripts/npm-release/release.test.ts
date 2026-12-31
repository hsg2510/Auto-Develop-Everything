import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import {
    appendFile,
    cp,
    mkdir,
    mkdtemp,
    readdir,
    readFile,
    realpath,
    rm,
    writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeRegistry, integrityOf } from '../../packages/adapters/runtime/testing/registry.js';
import { lockOf } from '../../packages/adapters/runtime/testing/release.js';
import { folderOf, manifestOf, type Manifest } from './candidate.js';
import { anonymousEnvironment, run, type Outcome, type Run } from './commands.js';
import { isolatedEnvironment, verifyConsumer } from './consumer.js';
import { prepareRelease } from './prepare.js';
import { approvedVersion, publishRelease } from './publish.js';
import registries from './registries.json' with { type: 'json' };

const NAME = 'auto-develop-everything';
const VERSION = '0.8.0';
let base: string;
let root: string;
beforeEach(async () => {
    base = await realpath(await mkdtemp(path.join(os.tmpdir(), 'ade releasing ')));
    root = path.join(base, 'workspace');
    await mkdir(root);
    await writeFile(path.join(root, '.gitignore'), 'artifacts/\n');
    await describeRoot({});
    git('init', '-q');
    commit();
});
afterEach(() => rm(base, { recursive: true, force: true }));

function git(...args: readonly string[]): string {
    const who = ['-c', 'user.name=t', '-c', 'user.email=t@example.test'];
    return execFileSync('git', [...who, '-c', 'commit.gpgsign=false', ...args], {
        cwd: root,
        encoding: 'utf8',
    });
}
function commit(): void {
    git('add', '.');
    git('commit', '-qm', 'state', '--allow-empty');
}
function describeRoot(more: object): Promise<void> {
    const about = { name: NAME, version: VERSION, private: true, ...more };
    return writeFile(path.join(root, 'package.json'), JSON.stringify(about));
}

/** Does just enough of `ade` for a release: tells its version, joins a project and has an SDK. */
const program = (version: string) => `
import { createHash } from 'node:crypto';
import fs from 'node:fs';
const args = process.argv.slice(2);
if (args.at(-1) === '--version') console.log('${version}');
else {
    const own = (name) => new URL('../runtime/' + name, import.meta.url);
    const sha256 = createHash('sha256').update(fs.readFileSync(args.at(-1))).digest('hex');
    fs.mkdirSync('.ade');
    fs.copyFileSync(own('launcher.js'), '.ade/ade.mjs');
    fs.copyFileSync(own('ade.lock.json'), '.ade/ade.lock.json');
    fs.writeFileSync('.ade/config.json', JSON.stringify({ ade: { version: '${VERSION}', sha256 } }));
}
`;
interface Contents {
    readonly about?: object;
    readonly tells?: string;
    readonly sdk?: string;
    readonly more?: string;
}
async function pack(target: string, contents: Contents = {}): Promise<string> {
    const { about = {}, tells = VERSION, more } = contents;
    const { sdk = 'export const createAgent = () => {}, createQaAgent = () => {};' } = contents;
    const stage = await mkdtemp(path.join(base, 'stage-'));
    const inner = path.join(stage, 'package');
    await mkdir(path.join(inner, 'cli'), { recursive: true });
    await mkdir(path.join(inner, 'runtime'));
    const manifest = {
        name: NAME,
        version: VERSION,
        type: 'module',
        bin: { ade: 'cli/index.js' },
        exports: './index.js',
        publishConfig: { registry: registries.publish },
        ...about,
    };
    await writeFile(path.join(inner, 'package.json'), JSON.stringify(manifest));
    await writeFile(path.join(inner, 'cli/index.js'), program(tells));
    await writeFile(path.join(inner, 'index.js'), sdk);
    if (more !== undefined) await writeFile(path.join(inner, more), 'x');
    await cp('packages/adapters/runtime/dist/launcher.js', path.join(inner, 'runtime/launcher.js'));
    // A lock always names something. This dependency is only for the registry of these tests.
    await writeFile(path.join(inner, 'runtime/ade.lock.json'), await tinyLock());
    const file = path.join(target, `${NAME}-${VERSION}.tgz`);
    execFileSync('tar', ['-czf', file, '-C', stage, 'package']);
    return file;
}
let tiny = '';
function tinyLock(): Promise<string> {
    const resolved = 'https://registry.npmjs.org/ade-tiny/-/ade-tiny-1.0.0.tgz';
    const integrity = tiny || 'sha512-' + Buffer.alloc(64).toString('base64');
    const packages = { 'node_modules/ade-tiny': { version: '1.0.0', resolved, integrity } };
    return Promise.resolve(
        lockOf(VERSION, tiny ? packages : {}, tiny ? { 'ade-tiny': '1.0.0' } : {})
    );
}

const nothing = () => Promise.resolve();
const done = (stdout = ''): Outcome => ({ status: 0, stdout, stderr: '' });
const failed = (code: string): Outcome => ({
    status: 1,
    stdout: JSON.stringify({ error: { code } }),
    stderr: `npm error code ${code}`,
});
/** Git is real. Building and npm answer as a test wants, and leave a trace. */
class Tools {
    readonly calls: string[][] = [];
    readonly waits: number[] = [];
    readonly logs: string[] = [];
    verified = 0;
    build: (stage: string) => Promise<unknown> = (stage) => pack(stage);
    npm: (args: readonly string[]) => Outcome = () => failed('EUNEXPECTED');
    verify = (): Promise<void> => {
        this.verified += 1;
        return Promise.resolve();
    };
    readonly run: Run = async (command, args, options) => {
        if (command === 'git') return run(command, args, options);
        this.calls.push([path.basename(command), ...args]);
        if (command === 'npm') return this.npm(args);
        if (args[0] === 'scripts/pack.ts') await this.build(args[1]!);
        return done();
    };
    readonly wait = (milliseconds: number): Promise<void> => {
        this.waits.push(milliseconds);
        return Promise.resolve();
    };
    readonly log = (message: string): void => {
        this.logs.push(message);
    };
    get asked(): readonly string[] {
        return this.calls
            .filter(([command]) => command === 'npm')
            .map((call) => call[1]! + (call.includes('--dry-run') ? ' --dry-run' : ''));
    }
}
let tools: Tools;
beforeEach(() => {
    tools = new Tools();
    tiny = '';
});
const left = () => readdir(path.join(root, 'artifacts/npm-release')).catch(() => []);

describe('preparing a candidate', () => {
    it('ADE-RELEASE-01 describes the archive and the commit it was built from', async () => {
        const manifest = await prepareRelease(root, tools);
        const folder = folderOf(root, VERSION);
        const data = await readFile(path.join(folder, `${NAME}-${VERSION}.tgz`));
        expect(manifest).toMatchObject({
            revision: git('rev-parse', 'HEAD').trim(),
            name: NAME,
            version: VERSION,
            tag: 'latest',
            filename: `${NAME}-${VERSION}.tgz`,
            size: data.length,
            integrity: integrityOf(data),
            files: expect.arrayContaining(['package/cli/index.js']) as string[],
            publishRegistry: registries.publish,
            installRegistry: registries.install,
        });
        expect(manifest.sha256).toMatch(/^[a-f\d]{64}$/u);
        const written = await readFile(path.join(folder, 'release-manifest.json'), 'utf8');
        expect(JSON.parse(written)).toEqual(manifest);
        expect(await left()).toEqual([`${NAME}-${VERSION}`]);
        expect(tools.verified).toBe(1);
        expect(tools.calls[0]).toEqual(['pnpm', 'exec', 'tsc', '-b', '--force']);
    });
    it.each([
        ['a change', () => describeRoot({ note: 1 }), '미추적'],
        ['a new file', () => writeFile(path.join(root, 'new.txt'), ''), '미추적'],
        [
            'a workspace that could be published',
            async () => {
                await describeRoot({ private: false });
                commit();
            },
            'private',
        ],
    ])('ADE-RELEASE-01 builds nothing with %s', async (_name, change, reason) => {
        await change();
        await expect(prepareRelease(root, tools)).rejects.toThrow(reason);
        expect(tools.calls).toEqual([]);
        expect(await left()).toEqual([]);
    });
    it('ADE-RELEASE-01 keeps the candidate that is there', async () => {
        await prepareRelease(root, tools);
        const before = await readFile(path.join(folderOf(root, VERSION), 'release-manifest.json'));
        const again = new Tools();
        await expect(prepareRelease(root, again)).rejects.toThrow('덮어쓰지 않았습니다');
        expect(again.calls).toEqual([]);
        const after = await readFile(path.join(folderOf(root, VERSION), 'release-manifest.json'));
        expect(after).toEqual(before);
    });
    it.each([
        ['a file changes', () => writeFile(path.join(root, 'built.txt'), ''), '미추적'],
        [
            'HEAD moves',
            () => {
                commit();
                return Promise.resolve();
            },
            'HEAD가 바뀌었습니다',
        ],
    ])('ADE-RELEASE-01 leaves nothing when %s during the build', async (_name, change, reason) => {
        tools.build = async (stage) => {
            await pack(stage);
            await change();
        };
        await expect(prepareRelease(root, tools)).rejects.toThrow(reason);
        expect(await left()).toEqual([]);
    });
    it('ADE-RELEASE-01 leaves nothing when the package does not work', async () => {
        tools.verify = () => Promise.reject(new Error('does not start'));
        await expect(prepareRelease(root, tools)).rejects.toThrow('does not start');
        expect(await left()).toEqual([]);
    });
    it('ADE-RELEASE-06 gives early versions a tag of their own', async () => {
        const version = '0.9.0-rc.1';
        const data = await readFile(await pack(base, { about: { version } }));
        expect(manifestOf(data, version, 'x').tag).toBe('next');
    });
});

const packageJson = () => path.join(root, 'package.json');
const archive = () => path.join(folderOf(root, VERSION), `${NAME}-${VERSION}.tgz`);
async function rewrite(change: (manifest: Manifest) => object): Promise<void> {
    const file = path.join(folderOf(root, VERSION), 'release-manifest.json');
    const manifest = JSON.parse(await readFile(file, 'utf8')) as Manifest;
    await writeFile(file, JSON.stringify(change(manifest)));
}
describe('checking the candidate again', () => {
    beforeEach(async () => {
        await prepareRelease(root, tools);
        tools = new Tools();
    });
    it.each([
        ['no candidate', () => rm(folderOf(root, VERSION), { recursive: true }), 'prepare'],
        ['a broken manifest', () => rewrite(() => []), 'schemaVersion'],
        ['another version', () => rewrite((all) => ({ ...all, version: '0.8.1' })), 'version'],
        [
            'another registry',
            () => rewrite((all) => ({ ...all, publishRegistry: 'https://registry.npmjs.org/' })),
            'publishRegistry',
        ],
        ['an unknown field', () => rewrite((all) => ({ ...all, extra: 1 })), 'extra'],
        [
            'another commit',
            () => {
                commit();
                return Promise.resolve();
            },
            'revision',
        ],
        ['a changed file', () => appendFile(packageJson(), '\n'), '미추적'],
        [
            'other bytes',
            async () => {
                await rm(archive());
                await pack(path.dirname(archive()), { sdk: 'export {};' });
            },
            'sha256',
        ],
        [
            'a package for the public registry',
            async () => {
                await rm(archive());
                const about = { publishConfig: { registry: 'https://registry.npmjs.org/' } };
                await pack(path.dirname(archive()), { about });
            },
            'publishConfig',
        ],
        [
            'a package without a registry',
            async () => {
                await rm(archive());
                await pack(path.dirname(archive()), { about: { publishConfig: undefined } });
            },
            'publishConfig',
        ],
        [
            'another package',
            async () => {
                await rm(archive());
                await pack(path.dirname(archive()), { about: { name: 'other' } });
            },
            '이름',
        ],
        [
            'settings of npm in the package',
            async () => {
                await rm(archive());
                await pack(path.dirname(archive()), { more: '.npmrc' });
            },
            '.npmrc',
        ],
    ])('ADE-RELEASE-03 does not start npm with %s', async (_name, change, reason) => {
        await change();
        await expect(publishRelease(root, VERSION, tools)).rejects.toThrow(reason);
        expect(tools.calls).toEqual([]);
        expect(tools.verified).toBe(0);
    });
});

/** Two registries that share what was published, the second one a little later. */
class Registries {
    published: string | undefined;
    tagged: string | undefined = '0.7.0';
    late = 0;
    lateTag = 0;
    login = true;
    lookup: Outcome | undefined;
    dryRun: ((integrity: string) => object) | undefined;
    onPublish: () => Outcome = () => done();
    constructor(private readonly integrity: string) {}
    readonly answer = (args: readonly string[]): Outcome => {
        const [command] = args;
        if (command === 'whoami') return this.login ? done('tester') : failed('ENEEDAUTH');
        if (command === 'publish') {
            const report = (this.dryRun ?? ((integrity) => ({ [NAME]: { integrity } })))(
                this.integrity
            );
            if (args.includes('--dry-run')) return done(JSON.stringify(report));
            const outcome = this.onPublish();
            if (outcome.status === 0) [this.published, this.tagged] = [this.integrity, VERSION];
            return outcome;
        }
        if (this.lookup) return this.lookup;
        const reading = args.includes(`--registry=${registries.install}`);
        if (this.published === undefined) return failed('E404');
        if (reading && this.late-- > 0) return failed('E404');
        const latest = reading && this.lateTag-- > 0 ? '0.7.0' : this.tagged;
        return done(
            JSON.stringify({
                name: NAME,
                version: VERSION,
                'dist.integrity': this.published,
                'dist-tags': { latest },
            })
        );
    };
}
describe('publishing', () => {
    let registry: Registries;
    beforeEach(async () => {
        const { integrity } = await prepareRelease(root, tools);
        tools = new Tools();
        registry = new Registries(integrity);
        tools.npm = registry.answer;
    });
    const other = 'sha512-' + Buffer.alloc(64).toString('base64');

    it('ADE-RELEASE-04 only rehearses without an approval', async () => {
        expect(await publishRelease(root, undefined, tools)).toBe('checked');
        expect(tools.asked).toEqual(['whoami', 'view', 'view', 'publish --dry-run']);
        expect(tools.verified).toBe(1);
        expect(registry.published).toBeUndefined();
    });
    it('ADE-RELEASE-04 ADE-RELEASE-06 publishes the approved version and reads it back', async () => {
        expect(await publishRelease(root, VERSION, tools)).toBe('published');
        expect(tools.asked).toEqual([
            'whoami',
            'view',
            'view',
            'publish --dry-run',
            'publish',
            'view',
        ]);
        const publishing = tools.calls.filter(([, command]) => command === 'publish');
        for (const call of publishing)
            expect(call).toEqual(
                expect.arrayContaining([`--registry=${registries.publish}`, '--tag=latest'])
            );
    });
    it('ADE-RELEASE-04 refuses the approval of another version', async () => {
        await expect(publishRelease(root, '0.7.9', tools)).rejects.toThrow('0.7.9');
        expect(tools.calls).toEqual([]);
    });
    it.each([
        [[], undefined],
        [['--'], undefined],
        [['--publish', '--approve', '0.8.0'], '0.8.0'],
        [['--', '--publish', '--approve=0.8.0'], '0.8.0'],
    ])('ADE-RELEASE-04 reads %j', (args, expected) => {
        expect(approvedVersion(args)).toBe(expected);
    });
    it.each([
        [['--publish'], '승인'],
        [['--approve', '0.8.0'], '사용법'],
        [['--publish', '--approve'], '사용법'],
        [['--force'], '사용법'],
        [['0.8.0'], '사용법'],
    ])('ADE-RELEASE-04 refuses %j', (args, reason) => {
        expect(() => approvedVersion(args)).toThrow(reason);
    });
    it('ADE-RELEASE-04 tells how to log in and does nothing else', async () => {
        registry.login = false;
        await expect(publishRelease(root, VERSION, tools)).rejects.toThrow(
            `npm login --registry=${registries.publish}`
        );
        expect(tools.asked).toEqual(['whoami']);
    });
    it.each([
        ['older', (integrity: string) => ({ integrity: integrity.replace('sha512-', 'sha512-x') })],
        ['silent', () => ({})],
    ])('ADE-RELEASE-04 stops when a %s npm would send something else', async (_name, dryRun) => {
        registry.dryRun = dryRun;
        await expect(publishRelease(root, VERSION, tools)).rejects.toThrow(
            '검토한 후보와 다릅니다'
        );
        expect(registry.published).toBeUndefined();
    });
    it('ADE-RELEASE-04 stops when the checkout changes after the rehearsal', async () => {
        registry.dryRun = (integrity) => {
            git('commit', '-qm', 'later', '--allow-empty');
            return { integrity };
        };
        await expect(publishRelease(root, VERSION, tools)).rejects.toThrow('revision');
        expect(registry.published).toBeUndefined();
    });
    it('ADE-RELEASE-04 publishes neither of two candidates that took turns', async () => {
        registry.dryRun = (integrity) => {
            // Somebody has prepared the next commit meanwhile, in every way as it should be.
            git('commit', '-qm', 'later', '--allow-empty');
            const data = readFileSync(archive());
            const manifest = manifestOf(data, VERSION, git('rev-parse', 'HEAD').trim());
            const file = path.join(folderOf(root, VERSION), 'release-manifest.json');
            writeFileSync(file, JSON.stringify(manifest));
            return { integrity };
        };
        await expect(publishRelease(root, VERSION, tools)).rejects.toThrow('후보가 바뀌었습니다');
        expect(registry.published).toBeUndefined();
    });
    it('ADE-RELEASE-04 does not send a copy that was changed', async () => {
        registry.dryRun = (integrity) => {
            const publishing = tools.calls.find(([, command]) => command === 'publish');
            appendFileSync(publishing?.[2] ?? '', 'more');
            return { integrity };
        };
        await expect(publishRelease(root, VERSION, tools)).rejects.toThrow('후보가 바뀌었습니다');
        expect(registry.published).toBeUndefined();
    });
    it('ADE-RELEASE-05 skips the same bytes, also when a later version has the tag', async () => {
        await publishRelease(root, VERSION, tools);
        registry.tagged = '0.9.0';
        tools.calls.length = 0;
        expect(await publishRelease(root, VERSION, tools)).toBe('unchanged');
        expect(tools.asked).toEqual(['whoami', 'view', 'view', 'view']);
        expect(tools.logs.join('\n')).toContain('latest: 0.9.0');
    });
    it('ADE-RELEASE-05 never replaces other bytes', async () => {
        registry.published = other;
        await expect(publishRelease(root, VERSION, tools)).rejects.toThrow(other);
        expect(tools.asked).toEqual(['whoami', 'view']);
    });
    it.each([
        ['an error', failed('E500')],
        ['no answer', done('nonsense')],
    ])('ADE-RELEASE-05 publishes nothing after %s', async (_name, lookup) => {
        registry.lookup = lookup;
        await expect(publishRelease(root, VERSION, tools)).rejects.toThrow(registries.publish);
        expect(tools.asked).toEqual(['whoami', 'view']);
    });
    it('ADE-RELEASE-05 can be repeated when the answer to publishing was lost', async () => {
        registry.onPublish = () => {
            registry.onPublish = () => failed('EUNEXPECTED');
            [registry.published, registry.tagged] = [integrityFrom(tools), VERSION];
            return failed('ETIMEDOUT');
        };
        await expect(publishRelease(root, VERSION, tools)).rejects.toThrow('다시 실행');
        expect(await publishRelease(root, VERSION, tools)).toBe('unchanged');
    });
    it.each([
        ['the version', { late: 2 }, 2],
        ['the tag', { lateTag: 1 }, 1],
    ])('ADE-RELEASE-06 waits until %s can be seen', async (_name, delay, waits) => {
        registry.onPublish = () => {
            Object.assign(registry, delay);
            return done();
        };
        expect(await publishRelease(root, VERSION, tools)).toBe('published');
        expect(tools.waits).toEqual(Array.from({ length: waits }, () => 5000));
    });
    it('ADE-RELEASE-06 gives up after six attempts', async () => {
        registry.onPublish = () => {
            registry.late = 99;
            return done();
        };
        await expect(publishRelease(root, VERSION, tools)).rejects.toThrow('게시는 했지만');
        expect(tools.waits).toHaveLength(5);
    });
    it('ADE-RELEASE-06 does not wait for other bytes to go away', async () => {
        const answer = tools.npm;
        tools.npm = (args) => {
            const outcome = answer(args);
            if (args[0] === 'publish' && !args.includes('--dry-run')) registry.published = other;
            return outcome;
        };
        await expect(publishRelease(root, VERSION, tools)).rejects.toThrow('내용이 다른');
        expect(tools.waits).toEqual([]);
    });
});
function integrityFrom({ logs }: Tools): string {
    return /sha512-\S+/u.exec(logs.join('\n'))?.[0] ?? '';
}

describe('with the real npm', () => {
    let registry: FakeRegistry;
    beforeEach(async () => {
        registry = await FakeRegistry.start(base);
        tiny = await registry.addSmall('ade-tiny');
    });
    afterEach(() => registry.close());
    /** Everything that a command starts goes to the registry of the test. */
    const led: Run = (command, args, options) =>
        run(command, args, { ...options, env: { ...options.env, ...registry.env } });

    it('ADE-RELEASE-02 uses the package in a project and in a clone of it', async () => {
        const file = await pack(base, { about: { dependencies: { 'ade-tiny': '1.0.0' } } });
        const data = await readFile(file);
        await verifyConsumer({ manifest: manifestOf(data, VERSION, 'x'), data }, led);
        const hosts = new Set(registry.hosts);
        expect(hosts).toEqual(new Set(['artifactory.navercorp.com:443']));
        expect(registry.seen.some(({ authorized }) => authorized)).toBe(false);
    });
    it.each([
        ['a command of another version', { tells: '0.7.0' }, 'CLI의 버전'],
        ['an SDK that cannot be loaded', { sdk: 'export {};' }, '실행에 실패'],
    ])('ADE-RELEASE-02 refuses %s', async (_name, contents, reason) => {
        const data = await readFile(await pack(base, contents));
        const candidate = { manifest: manifestOf(data, VERSION, 'x'), data };
        await expect(verifyConsumer(candidate, led)).rejects.toThrow(reason);
    });
    const place = new URL(registries.publish);
    /** Goes through the whole release, with a login and other settings of the user. */
    async function released(approved?: string, settings = '') {
        const file = path.join(base, 'user.npmrc');
        const login = `//${place.host}${place.pathname}:_authToken=hunter2`;
        await writeFile(file, `registry=https://example.test/\n${login}\n${settings}\n`);
        const said: unknown[] = [];
        const real: Run = async (command, args, options) => {
            if (command !== 'npm') return run(command, args, options);
            const anybody = options.env?.['npm_config_registry'] !== undefined;
            const user = anybody ? {} : { npm_config_userconfig: file };
            // The cache is left to the command, as for a user.
            const { npm_config_cache: _, ...way } = registry.env;
            const env = { ...options.env, ...way, ...user };
            const outcome = await run(command, args, { ...options, env });
            said.push(outcome);
            return outcome;
        };
        const log = (message: string) => said.push(message);
        const parts = { run: real, verify: nothing, wait: nothing, log };
        const result = await publishRelease(root, approved, parts).catch((error: unknown) => {
            said.push(String(error));
            return 'refused';
        });
        expect(JSON.stringify(said)).not.toContain('hunter2');
        return { result, said: JSON.stringify(said) };
    }
    const own = ['artifactory.navercorp.com:443'];
    const sent = () => registry.versions.get(`${NAME}@${VERSION}`);

    it('ADE-RELEASE-07 reaches only the two registries, and keeps the login to one of them', async () => {
        await prepareRelease(root, tools);
        expect(await released()).toMatchObject({ result: 'checked' });
        expect(sent()).toBeUndefined();
        expect(await released(VERSION)).toMatchObject({ result: 'published' });
        expect(sent()?.data).toEqual(await readFile(archive()));
        expect(await released(VERSION)).toMatchObject({ result: 'unchanged' });

        expect(new Set(registry.hosts)).toEqual(new Set(own));
        const { pathname } = new URL(registries.install);
        const reads = registry.seen.filter((seen) => seen.path.startsWith(pathname));
        expect(reads.length).toBeGreaterThan(0);
        expect(reads.some(({ authorized, method }) => authorized || method !== 'GET')).toBe(false);
        const writes = registry.seen.filter(({ method }) => method === 'PUT');
        expect(writes.map((seen) => seen.path)).toEqual([place.pathname + NAME]);
    });
    it('ADE-RELEASE-07 is not led away by a scope of the user', async () => {
        await prepareRelease(root, tools);
        const settings = 'scope=@team\n@team:registry=https://example.test/\ndry-run=true';
        expect(await released(VERSION, settings)).toMatchObject({ result: 'published' });
        expect(new Set(registry.hosts)).toEqual(new Set(own));
    });
    it.each([
        [307, 'https://example.test/take'],
        [308, 'https://example.test/take'],
        [307, `${place.origin}/artifactory/api/npm/npm-other/${NAME}`],
    ])('ADE-RELEASE-07 sends nothing along after a %i to %s', async (status, location) => {
        await prepareRelease(root, tools);
        registry.override = ({ method }) =>
            method === 'PUT' ? { status, headers: { location } } : undefined;
        const { result, said } = await released(VERSION);
        expect(result).toBe('refused');
        expect(said).toContain('게시했는지 알 수 없습니다');
        expect(said).toContain('Refused to leave');
        expect(new Set(registry.hosts)).toEqual(new Set(own));
        const writes = registry.seen.filter(({ method }) => method === 'PUT');
        expect(new Set(writes.map((seen) => seen.path))).toEqual(new Set([place.pathname + NAME]));
    });
    it('ADE-RELEASE-07 believes no earlier answer in the cache of the user', async () => {
        await prepareRelease(root, tools);
        const cache = `cache=${path.join(base, 'user cache')}`;
        expect(await released(VERSION, cache)).toMatchObject({ result: 'published' });
        // The registry has lost it, and cannot be reached for a look.
        registry.override = ({ path: asked }) =>
            asked.endsWith('/whoami') ? undefined : { status: 503 };
        const { result, said } = await released(VERSION, cache);
        expect(result).toBe('refused');
        expect(said).toContain('조회하지 못했습니다');
        expect(await readdir(base)).not.toContain('user cache');
    });
});

describe('with settings of the caller', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });
    it('ADE-RELEASE-07 takes none of them to the registry for reading', () => {
        vi.stubEnv('npm_config_registry', 'https://example.test/');
        vi.stubEnv('NPM_CONFIG_USERCONFIG', '/somewhere/.npmrc');
        vi.stubEnv('npm_config_//example.test/:_authToken', 'hunter2');
        const env = anonymousEnvironment(base);
        expect(env['npm_config_registry']).toBe(registries.install);
        expect(env['NPM_CONFIG_USERCONFIG']).toBeUndefined();
        expect(JSON.stringify(env)).not.toContain('hunter2');
    });
    it('ADE-RELEASE-01 ADE-RELEASE-02 stays out of the repository that called it', async () => {
        const victim = path.join(base, 'victim');
        execFileSync('git', ['init', '-q', victim]);
        const config = path.join(base, 'gitconfig');
        await writeFile(config, '[user]\n\tname = somebody\n');
        vi.stubEnv('GIT_DIR', path.join(victim, '.git'));
        vi.stubEnv('GIT_WORK_TREE', victim);
        vi.stubEnv('GIT_INDEX_FILE', path.join(victim, '.git/index'));
        vi.stubEnv('GIT_CONFIG_GLOBAL', config);
        vi.stubEnv('ADE_HOME', victim);
        vi.stubEnv('ADE_ARCHIVE_DIR', victim);
        const env = isolatedEnvironment(base);
        const names = Object.keys(env).filter((name) => /^(?:GIT|ADE)_/u.test(name));
        expect(names.toSorted()).toEqual([
            'GIT_CONFIG_GLOBAL',
            'GIT_CONFIG_NOSYSTEM',
            'GIT_CONFIG_SYSTEM',
            'GIT_TERMINAL_PROMPT',
        ]);
        const inside = path.join(base, 'inside');
        await mkdir(inside);
        const options = { cwd: inside, env };
        await run('git', ['init', '-q'], options);
        await writeFile(path.join(inside, 'a.txt'), 'a');
        await run('git', ['add', '.'], options);
        const { stdout } = await run('git', ['ls-files'], options);
        expect(stdout).toBe('a.txt\n');
        expect(await run('git', ['config', '--global', '--list'], options)).toMatchObject({
            stdout: '',
        });
        expect(await readdir(path.join(victim, '.git'))).not.toContain('index');

        const manifest = await prepareRelease(root, tools);
        vi.unstubAllEnvs();
        expect(manifest.revision).toBe(git('rev-parse', 'HEAD').trim());
    });
});
