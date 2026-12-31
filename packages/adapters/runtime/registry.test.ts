import { spawn } from 'node:child_process';
import {
    appendFile,
    copyFile,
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
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { placesIn, REGISTRY } from './launcher.js';
import { FakeRegistry } from './testing/registry.js';
import { lockOf, release, type Release } from './testing/release.js';

const NAME = 'auto-develop-everything';
const PUBLIC = 'https://registry.npmjs.org/';
const launcher = path.resolve('packages/adapters/runtime/dist/launcher.js');
let base: string;
let home: string;
let registry: FakeRegistry;
let good: Release;
let integrity: string;
let dependency: string;
beforeEach(async () => {
    base = await realpath(await mkdtemp(path.join(os.tmpdir(), 'ade registry ')));
    home = path.join(base, 'home');
    registry = await FakeRegistry.start(base);
    dependency = await registry.addSmall('ade-tiny');
    const resolved = `${PUBLIC}ade-tiny/-/ade-tiny-1.0.0.tgz`;
    good = await withDependency(resolved);
    integrity = await registry.add(NAME, '0.8.0', good.file);
});
afterEach(async () => {
    await registry.close();
    await rm(base, { recursive: true, force: true });
});

function withDependency(resolved: string): Promise<Release> {
    const dependencies = { 'ade-tiny': '1.0.0' };
    const packages = {
        'node_modules/ade-tiny': { version: '1.0.0', resolved, integrity: dependency },
    };
    const lock = lockOf('0.8.0', packages, dependencies);
    return release(base, '0.8.0', { dependencies, lock });
}
/** A clone on a computer that has nothing but Node. */
async function clone(name: string, pin: object = {}, lock = good.lock): Promise<string> {
    const project = path.join(base, name);
    await mkdir(path.join(project, '.ade'), { recursive: true });
    await copyFile(launcher, path.join(project, '.ade/ade.mjs'));
    const ade = {
        version: '0.8.0',
        file: `${NAME}-0.8.0.tgz`,
        sha256: good.sha256,
        registry: REGISTRY,
        integrity,
        ...pin,
    };
    await writeFile(path.join(project, '.ade/config.json'), JSON.stringify({ ade }));
    await writeFile(path.join(project, '.ade/ade.lock.json'), lock);
    return project;
}
interface Ended {
    readonly code: number | null;
    readonly stdout: string;
    readonly stderr: string;
}
function start(project: string, env: NodeJS.ProcessEnv = {}): Promise<Ended> {
    const { PATH, TMPDIR } = process.env;
    const child = spawn(process.execPath, [path.join(project, '.ade/ade.mjs'), '--version'], {
        cwd: project,
        env: {
            PATH,
            TMPDIR,
            HOME: path.join(base, 'user'),
            ADE_HOME: home,
            ...registry.env,
            ...env,
        },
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
const runtimes = () => readdir(path.join(home, 'runtime')).catch(() => []);

describe('a fresh clone', () => {
    it('ADE-PROJECT-24 gets the version and its dependencies from the registry of the company', async () => {
        const app = await clone('app');
        const first = await start(app);
        expect(first).toMatchObject({ code: 0, stdout: '0.8.0\n' });
        expect(new Set(registry.hosts)).toEqual(new Set(['artifactory.navercorp.com:443']));
        const root = '/artifactory/api/npm/npm-naver/';
        const asked = registry.seen.map(({ path: place }) => place);
        expect(new Set(asked)).toEqual(
            new Set([`${root}${NAME}/-/${NAME}-0.8.0.tgz`, `${root}ade-tiny/-/ade-tiny-1.0.0.tgz`])
        );
        const installed = path.join(home, 'runtime/0.8.0/node_modules/ade-tiny/package.json');
        expect(await readFile(installed, 'utf8')).toContain('ade-tiny');
        // What Git shares stays as it was.
        expect(await readFile(path.join(app, '.ade/ade.lock.json'), 'utf8')).toBe(good.lock);

        const before = registry.hosts.length;
        const second = await start(app, { PATH: '/nowhere' });
        expect(second).toEqual({ code: 0, stdout: '0.8.0\n', stderr: '' });
        expect(registry.hosts).toHaveLength(before);
    });
    it('ADE-PROJECT-24 repairs a damaged version without another download', async () => {
        const app = await clone('app');
        await start(app);
        expect(await readdir(path.join(home, 'archives'))).toEqual([good.sha256 + '.tgz']);
        await appendFile(path.join(home, 'runtime/0.8.0/cli/index.js'), '// changed\n');
        registry.seen.length = 0;
        expect(await start(app)).toMatchObject({ code: 0, stdout: '0.8.0\n' });
        expect(registry.seen.filter(({ path: place }) => place.includes(NAME))).toEqual([]);
    });
    it('ADE-PROJECT-24 keeps another version from an archive beside it', async () => {
        const other = await release(base, '0.7.0');
        const old = await clone(
            'old',
            {
                version: '0.7.0',
                file: other.file,
                sha256: other.sha256,
                registry: null,
                integrity: null,
            },
            other.lock
        );
        const app = await clone('app');
        expect(await start(old)).toMatchObject({ stdout: '0.7.0\n' });
        expect(await start(app)).toMatchObject({ stdout: '0.8.0\n' });
        expect(await start(old)).toMatchObject({ stdout: '0.7.0\n', stderr: '' });
        expect(await runtimes()).toEqual(['0.7.0', '0.8.0']);
    });
    it('ADE-PROJECT-24 tries again when the first connections fail', async () => {
        let failures = 2;
        registry.override = () => (failures-- > 0 ? { status: 503 } : undefined);
        expect(await start(await clone('app'))).toMatchObject({ code: 0, stdout: '0.8.0\n' });
    });
});

const secret = 'https://user:hunter2@example.test/';
describe('what may not be used', () => {
    it.each([
        ['another registry', { registry: secret }],
        ['the public registry', { registry: PUBLIC }],
        ['a registry that looks alike', { registry: REGISTRY + '../npm-other/' }],
        ['no integrity', { integrity: null }],
        ['an integrity of another kind', { integrity: 'sha1-abc' }],
    ])('ADE-PROJECT-25 connects to nothing with %s', async (_name, pin) => {
        const ended = await start(await clone('app', pin));
        expect(ended).toMatchObject({ code: 1, stdout: '' });
        expect(ended.stderr).toContain('.ade/config.json');
        expect(ended.stderr).not.toContain('hunter2');
        expect(registry.hosts).toEqual([]);
    });
    it.each([
        ['another host', `${secret}ade-tiny-1.0.0.tgz`],
        ['a way out of the registry', `${PUBLIC}../../npm-other/ade-tiny-1.0.0.tgz`],
        ['a hidden way out', `${PUBLIC}%2e%2e/npm-other/ade-tiny-1.0.0.tgz`],
        ['a repository', 'git+ssh://git@example.test/ade-tiny.git'],
    ])('ADE-PROJECT-25 connects to nothing when the lock names %s', async (_name, resolved) => {
        const { lock } = await withDependency(resolved);
        const ended = await start(await clone('app', {}, lock));
        expect(ended).toMatchObject({ code: 1, stdout: '' });
        expect(ended.stderr).toContain('node_modules/ade-tiny');
        expect(ended.stderr).not.toContain('hunter2');
        expect(registry.hosts).toEqual([]);
    });
    it.each([
        ['SHA-256', () => ({ sha256: 'b'.repeat(64) })],
        ['SHA-512', () => ({ integrity: 'sha512-' + Buffer.alloc(64).toString('base64') })],
    ])('ADE-PROJECT-25 refuses an archive with another %s', async (name, pin) => {
        const ended = await start(await clone('app', pin()));
        expect(ended).toMatchObject({ code: 1, stdout: '' });
        expect(ended.stderr).toContain(name);
        expect(await runtimes()).toEqual([]);
        expect(await readdir(home)).not.toContain('archives');
    });
    it('ADE-PROJECT-25 follows the registry nowhere else', async () => {
        const headers = { location: 'https://example.test/x.tgz' };
        registry.override = () => ({ status: 302, headers });
        const app = await clone('app', { url: 'https://example.test/x.tgz' });
        expect(await start(app)).toMatchObject({ code: 1, stdout: '' });
        expect(new Set(registry.hosts)).toEqual(new Set(['artifactory.navercorp.com:443']));
        expect(await runtimes()).toEqual([]);
    });
    it('ADE-PROJECT-25 follows no redirect of a dependency', async () => {
        const headers = { location: 'https://example.test/x.tgz' };
        registry.override = ({ path: place }) =>
            place.includes('ade-tiny') ? { status: 302, headers } : undefined;
        expect(await start(await clone('app'))).toMatchObject({ code: 1, stdout: '' });
        expect(new Set(registry.hosts)).toEqual(new Set(['artifactory.navercorp.com:443']));
        expect(await runtimes()).toEqual([]);
    });
    it('ADE-PROJECT-25 refuses a dependency with other bytes', async () => {
        registry.override = ({ path: place }) =>
            place.includes('ade-tiny') ? { status: 200, body: 'something else' } : undefined;
        const ended = await start(await clone('app'));
        expect(ended).toMatchObject({ code: 1, stdout: '' });
        expect(ended.stderr).toContain('node_modules/ade-tiny의 SHA-512');
        expect(await runtimes()).toEqual([]);
    });
    it('ADE-PROJECT-25 refuses a changed address although the version is installed', async () => {
        const app = await clone('app');
        expect(await start(app)).toMatchObject({ code: 0 });
        const { lock } = await withDependency(`${secret}ade-tiny-1.0.0.tgz`);
        await writeFile(path.join(app, '.ade/ade.lock.json'), lock);
        const ended = await start(app);
        expect(ended).toMatchObject({ code: 1, stdout: '' });
        expect(ended.stderr).toContain('node_modules/ade-tiny');
    });
    it('ADE-PROJECT-25 does not go on to ade.url without the registry', async () => {
        registry.override = () => ({ status: 500 });
        const ended = await start(await clone('app', { url: 'https://example.test/x.tgz' }));
        expect(ended.code).toBe(1);
        expect(ended.stderr).toContain('VPN');
        expect(registry.hosts.join(' ')).not.toContain('example.test');
    });
    it('ADE-PROJECT-25 leaves out the settings and logins of the user', async () => {
        const user = path.join(base, 'user');
        await mkdir(user);
        const place = '//artifactory.navercorp.com/artifactory/api/npm/npm-naver/';
        const settings = `registry=https://example.test/\n${place}:_authToken=hunter2\n`;
        await writeFile(path.join(user, '.npmrc'), settings);
        const ended = await start(await clone('app'), {
            npm_config_registry: 'https://example.test/',
            NPM_CONFIG_USERCONFIG: path.join(user, '.npmrc'),
            [`npm_config_${place}:_authToken`]: 'hunter2',
        });
        expect(ended).toMatchObject({ code: 0, stdout: '0.8.0\n' });
        expect(new Set(registry.hosts)).toEqual(new Set(['artifactory.navercorp.com:443']));
        expect(registry.seen.some(({ authorized }) => authorized)).toBe(false);
    });
});

describe('projects without the registry', () => {
    it.each(['sha256-of the team', 'sha512-short', { any: 1 }])(
        'ADE-PROJECT-26 leaves a field %j of the project alone',
        async (own) => {
            const { version, file, sha256, lock } = await release(base, '0.7.0');
            const pin = { version, file, sha256, registry: undefined, integrity: own };
            const app = await clone('app', pin, lock);
            expect(await start(app)).toMatchObject({ code: 0, stdout: '0.7.0\n' });
        }
    );
    it('ADE-PROJECT-26 never asks it for an archive that is missing', async () => {
        const app = await clone('app', { registry: null, integrity: null, file: 'none.tgz' });
        const ended = await start(app);
        expect(ended.code).toBe(1);
        expect(ended.stderr).toContain('ADE_ARCHIVE');
        expect(registry.hosts).toEqual([]);
    });
    it('ADE-PROJECT-26 installs dependencies with the settings of the user', async () => {
        const app = await clone('app', { registry: null, integrity: null, file: good.file });
        const ended = await start(app, { npm_config_registry: REGISTRY });
        expect(ended).toMatchObject({ code: 0, stdout: '0.8.0\n' });
        const elsewhere = await start(app, {
            ADE_HOME: path.join(base, 'elsewhere'),
            npm_config_cache: path.join(base, 'empty'),
            npm_config_fetch_retries: '0',
        });
        expect(elsewhere.code).toBe(1);
        expect(registry.hosts).toContain('registry.npmjs.org:443');
    });
});

it('ADE-PROJECT-25 knows the same registry as the release scripts', async () => {
    const text = await readFile('scripts/npm-release/registries.json', 'utf8');
    expect(JSON.parse(text)).toMatchObject({ install: REGISTRY });
});
it('ADE-PROJECT-24 moves every address of the lock that ADE ships', async () => {
    const lock = await readFile('packages/adapters/runtime/ade.lock.json', 'utf8');
    const places = placesIn(lock).map(({ place }) => PUBLIC + place);
    expect(places).toEqual([...lock.matchAll(/"resolved": "([^"]+)"/gu)].map(([, from]) => from));
    expect(places).toHaveLength(5);
});
