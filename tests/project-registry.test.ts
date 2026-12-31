import { execFileSync, spawn } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FakeRegistry, integrityOf } from '../packages/adapters/runtime/testing/registry.js';
import { release, type Release } from '../packages/adapters/runtime/testing/release.js';

const NAME = 'auto-develop-everything';
const READ = 'https://artifactory.navercorp.com/artifactory/api/npm/npm-naver/';
const cli = path.resolve('apps/cli/dist/index.js');
let base: string;
let app: string;
let registry: FakeRegistry;
let next: Release;
beforeEach(async () => {
    base = await realpath(await mkdtemp(path.join(os.tmpdir(), 'ade pinning ')));
    app = path.join(base, 'app');
    await mkdir(app);
    registry = await FakeRegistry.start(base);
    next = await release(base, '0.8.0');
    await registry.add(NAME, '0.8.0', next.file);
    execFileSync('git', ['init', '-q'], { cwd: app });
});
afterEach(async () => {
    await registry.close();
    await rm(base, { recursive: true, force: true });
});

interface Ended {
    readonly status: number | null;
    readonly stdout: string;
    readonly stderr: string;
}
/** Not `spawnSync`: the registry lives in this process and has to answer meanwhile. */
function node(args: readonly string[], home = 'home', cwd = app): Promise<Ended> {
    const { PATH, TMPDIR } = process.env;
    const user = path.join(base, 'user');
    const env = { PATH, TMPDIR, HOME: user, ADE_HOME: path.join(base, home), ...registry.env };
    const child = spawn(process.execPath, args, { cwd, env });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (data) => (stdout += String(data)));
    child.stderr.on('data', (data) => (stderr += String(data)));
    return new Promise((resolve) => {
        child.on('close', (status) => {
            resolve({ status, stdout, stderr });
        });
    });
}
async function project(...args: readonly string[]) {
    const ended = await node([cli, 'project', ...args]);
    const value = JSON.parse(ended.stdout === '' ? '{}' : ended.stdout) as Record<string, unknown>;
    return { ...ended, value };
}
const pinned = async () => {
    const text = await readFile(path.join(app, '.ade/config.json'), 'utf8');
    return (JSON.parse(text) as { ade: Record<string, unknown> }).ade;
};
async function everything(): Promise<Record<string, string>> {
    const found = await readdir(app, { recursive: true, withFileTypes: true });
    const files = found
        .filter((entry) => entry.isFile())
        .map((entry) => path.join(entry.parentPath, entry.name))
        .filter((file) => !file.includes('/.git/'));
    const texts = files.map(async (file) => [file, await readFile(file, 'latin1')] as const);
    return Object.fromEntries(await Promise.all(texts));
}
const source = () => ({ registry: READ, integrity: integrityOf(data) });
let data: Buffer;
beforeEach(async () => {
    data = await readFile(next.file);
});

describe('pinning a published version', () => {
    it('ADE-PROJECT-23 ADE-PROJECT-24 pins what has arrived, and a clone needs nothing else', async () => {
        const first = await project('init', '--registry-version', '0.8.0');
        expect(first).toMatchObject({ status: 0, value: { version: '0.8.0', registry: READ } });
        const file = `${NAME}-0.8.0.tgz`;
        const expected = { version: '0.8.0', file, sha256: next.sha256, ...source() };
        expect(await pinned()).toEqual(expected);
        const again = await project('init', '--registry-version', '0.8.0');
        expect(again).toMatchObject({ status: 0, value: { created: [], updated: [] } });
        const status = await project('status');
        expect(status.value).toMatchObject({ pinned: { registry: READ, state: 'ready' } });

        const who = ['-c', 'user.name=t', '-c', 'user.email=t@example.test'];
        execFileSync('git', ['add', '.'], { cwd: app });
        execFileSync('git', [...who, 'commit', '-qm', 'ade'], { cwd: app });
        const clone = path.join(base, 'clone');
        execFileSync('git', ['clone', '-q', app, clone]);
        await rm(next.file);
        const program = path.join(clone, '.ade/ade.mjs');
        const ended = await node([program, '--version'], 'another computer', clone);
        expect(ended).toMatchObject({ status: 0, stdout: '0.8.0\n' });
        expect(new Set(registry.hosts)).toEqual(new Set(['artifactory.navercorp.com:443']));
    });
    it.each([
        ['latest', '정확한 버전'],
        ['^0.8.0', '정확한 버전'],
        ['0.8', '정확한 버전'],
        ['0.7.0', '0.8.0 이상'],
    ])('ADE-PROJECT-23 refuses %s without asking the registry', async (version, reason) => {
        const refused = await project('init', '--registry-version', version);
        expect(refused.status).toBe(1);
        expect(refused.stderr).toContain(reason);
        expect(registry.hosts).toEqual([]);
        expect(await everything()).toEqual({});
    });
    it('ADE-PROJECT-23 refuses two sources at once', async () => {
        const args = ['--registry-version', '0.8.0', '--archive', next.file];
        const refused = await project('init', ...args);
        expect(refused.status).toBe(1);
        expect(refused.stderr).toContain('하나만');
        expect(registry.hosts).toEqual([]);
    });
    it('ADE-PROJECT-23 changes nothing when the registry cannot be trusted', async () => {
        const old = await release(base, '0.7.0');
        expect(await project('init', '--archive', old.file)).toMatchObject({ status: 0 });
        const before = await everything();
        const lie = 'sha512-' + Buffer.alloc(64).toString('base64');
        const [one, three] = [await release(base, '0.8.1'), await release(base, '0.8.3')];
        await registry.add(NAME, '0.8.1', one.file, lie);
        await registry.add(NAME, '0.8.2', three.file);
        for (const [version, reason] of [
            ['0.9.0', '이 버전이 없습니다'],
            ['0.8.1', '게시 정보와 달라'],
            ['0.8.2', '게시 정보와 달라'],
        ] as const) {
            const refused = await project('update', '--registry-version', version);
            expect(refused.status).toBe(1);
            expect(refused.stderr).toContain(reason);
            expect(await everything()).toEqual(before);
        }
    });
});

describe('changing where a version comes from', () => {
    it('ADE-PROJECT-26 keeps the registry on a plain update and drops it for another archive', async () => {
        await project('init', '--registry-version', '0.8.0');
        const before = await pinned();
        const plain = await project('update');
        expect(plain.value).toMatchObject({ created: [], updated: [], registry: READ });
        expect(await pinned()).toEqual(before);
        const other = await release(base, '0.8.1');
        const moved = await project('update', '--archive', other.file);
        expect(moved).toMatchObject({ status: 0, value: { registry: null } });
        const { version, sha256 } = other;
        expect(await pinned()).toEqual({ version, sha256, file: path.basename(other.file) });
    });
    it('ADE-PROJECT-26 leaves the registry when the same version comes from an archive', async () => {
        await project('init', '--registry-version', '0.8.0');
        const url = 'https://example.test/x.tgz';
        const mine = { ade: { ...(await pinned()), url } };
        await writeFile(path.join(app, '.ade/config.json'), JSON.stringify(mine));
        await mkdir(path.join(app, 'vendor'));
        const file = `vendor/${path.basename(next.file)}`;
        await writeFile(path.join(app, file), data);
        const moved = await project('update', '--archive', file);
        expect(moved).toMatchObject({ status: 0, value: { registry: null, urlToCheck: true } });
        expect(await pinned()).toEqual({ version: '0.8.0', sha256: next.sha256, file, url });
        const again = await project('update', '--archive', file);
        expect(again.value).toMatchObject({ created: [], updated: [], registry: null });
    });
    it('ADE-PROJECT-26 keeps a field that the project has named integrity', async () => {
        const old = await release(base, '0.7.0');
        await project('init', '--archive', old.file);
        const mine = { ade: { ...(await pinned()), integrity: 'sha256-ours' } };
        await writeFile(path.join(app, '.ade/config.json'), JSON.stringify(mine));
        const plain = await project('update');
        expect(plain.value).toMatchObject({ created: [], updated: [] });
        expect(await project('update', '--archive', next.file)).toMatchObject({ status: 0 });
        expect(await pinned()).toMatchObject({ version: '0.8.0', integrity: 'sha256-ours' });
        const moved = await project('update', '--registry-version', '0.8.0');
        expect(moved.status).toBe(0);
        expect(await pinned()).toMatchObject(source());
    });
    it('ADE-PROJECT-26 adds the registry to the same archive and keeps the rest', async () => {
        await mkdir(path.join(app, 'vendor'));
        const file = `vendor/${path.basename(next.file)}`;
        await writeFile(path.join(app, file), data);
        await project('init', '--archive', file);
        const url = 'https://example.test/x.tgz';
        const mine = { ade: { ...(await pinned()), url, team: 1 }, node: '24.0.0' };
        await writeFile(path.join(app, '.ade/config.json'), JSON.stringify(mine));
        const result = await project('init', '--registry-version', '0.8.0');
        expect(result).toMatchObject({ status: 0, value: { urlToCheck: false } });
        expect(result.value['updated']).toEqual(['.ade/config.json']);
        expect(await pinned()).toEqual({ ...mine.ade, ...source() });
    });
});
