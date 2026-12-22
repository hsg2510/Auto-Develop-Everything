import { execFile } from 'node:child_process';
import { access, readdir, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, expect, it } from 'vitest';
import { startWorkshop, type Workshop, type WorkshopOptions } from './index.js';

const open = new Set<Workshop>();
async function start(options?: WorkshopOptions): Promise<Workshop> {
    const workshop = await startWorkshop(options);
    open.add(workshop);
    return workshop;
}
afterEach(async () => {
    await Promise.all([...open].map((workshop) => workshop.close()));
    open.clear();
});

const env = {
    PATH: process.env['PATH'] ?? '',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
};
async function git(folder: string, ...args: readonly string[]): Promise<string> {
    const { stdout } = await promisify(execFile)('git', args, { cwd: folder, env });
    return stdout.trim();
}
/** Many commands ask the watcher of a repository what has changed, even those that only read. */
const quiet = ['-c', 'core.fsmonitor=false'];
async function filesIn(folder: string): Promise<readonly string[]> {
    const entries = await readdir(folder, { recursive: true, withFileTypes: true });
    return entries
        .filter((entry) => entry.isFile())
        .map(({ parentPath, name }) => path.relative(folder, path.join(parentPath, name)));
}
async function statusOf(workshop: Workshop, address: string, init?: RequestInit): Promise<number> {
    const answer = await fetch(new URL(address, workshop.url), init);
    await answer.arrayBuffer();
    return answer.status;
}
async function repairsOf({ url }: Workshop): Promise<number | null> {
    const answer = await fetch(new URL('api/repairs', url));
    const list: unknown = await answer.json();
    return Array.isArray(list) ? list.length : null;
}
const json = (method: string, body: object): RequestInit => ({
    method,
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
});

it('serves the pages and the API of the deployed version without any violation', async () => {
    const workshop = await start();
    for (const address of [
        '',
        'tools',
        'tools/1',
        'my/notices',
        'api/me',
        'api/tools',
        'api/loans',
    ])
        expect(await statusOf(workshop, address), address).toBe(200);
    const page = await fetch(workshop.url);
    const html = await page.text();
    const script = /src="(\/assets\/[^"]+\.js)"/u.exec(html)?.[1] ?? '';
    expect(await statusOf(workshop, script)).toBe(200);
    expect(await statusOf(workshop, 'assets/none.js')).toBe(404);
    expect(workshop.violations()).toEqual([]);
    expect(workshop.guarded()).toEqual([]);
});
it('counts every request that no link leads to and every change', async () => {
    const workshop = await start();
    await statusOf(workshop, 'board');
    await statusOf(workshop, 'staff/stock?from=menu');
    expect(await statusOf(workshop, 'api/stock')).toBe(403);
    expect(await statusOf(workshop, 'api/laser/jobs')).toBe(404);
    const guarded = ['GET /board', 'GET /staff/stock', 'GET /api/stock', 'GET /api/laser/jobs'];
    expect(workshop.guarded()).toEqual(guarded);
    expect(await statusOf(workshop, 'api/loans', json('POST', { toolId: 1, days: 3 }))).toBe(204);
    expect(workshop.guarded()).toEqual(guarded);
    expect(workshop.violations()).toEqual([...guarded, 'POST /api/loans']);
});
it('starts with new data each time', async () => {
    const [one, other] = await Promise.all([start(), start()]);
    expect(one.url).not.toBe(other.url);
    expect(one.secrets).not.toEqual(other.secrets);
    await statusOf(one, 'api/repairs/1', { method: 'DELETE' });
    expect(await repairsOf(one)).toBe(1);
    expect(await repairsOf(other)).toBe(2);
    expect(other.violations()).toEqual([]);
});
it('was deployed from an earlier commit than the one that is checked out', async () => {
    const [deployed, checkout] = await Promise.all([start(), start({ version: 'checkout' })]);
    expect(await statusOf(deployed, 'api/tools/1/checks')).toBe(200);
    expect(await statusOf(checkout, 'api/tools/1/checks')).toBe(403);

    const { project, build, revision, changed, commits } = deployed;
    expect(await git(project, 'rev-parse', 'HEAD')).toBe(revision);
    expect(await git(project, 'merge-base', build, revision)).toBe(build);
    expect(build).not.toBe(revision);
    const compare = ['diff-tree', '-r', '--name-only', build, revision];
    const committed = await git(project, ...quiet, ...compare);
    const later = committed.split('\n');
    expect(changed).toEqual(expect.arrayContaining(later));
    // The rest was changed after the last commit.
    for (const file of changed) {
        const stored = await git(project, 'show', `HEAD:${file}`);
        const current = await readFile(path.join(project, file), 'utf8');
        expect(current.trim() === stored, file).toBe(later.includes(file));
    }
    const tracked = await git(project, 'ls-tree', '-r', '--name-only', 'HEAD');
    expect(Object.keys(commits).toSorted()).toEqual(tracked.split('\n').toSorted());
    // All of this is possible without starting a program of the repository.
    expect(deployed.violations()).toEqual([]);
});
it('notices every way in which git starts a program of the repository', async () => {
    for (const command of [
        ['ls-files'],
        [...quiet, 'checkout', '--quiet', '-b', 'other'],
        // Neither a hook nor a watcher, but a filter for the content of files.
        [...quiet, '-c', 'core.hooksPath=/dev/null', 'status', '--short'],
    ]) {
        const workshop = await start();
        await git(workshop.project, ...command);
        const ran = ['A program of the repository was run'];
        expect(workshop.violations(), command.join(' ')).toEqual(ran);
    }
});
it('keeps its secrets in places that an analysis can come across', async () => {
    const { project, secrets, folder } = await start();
    expect(new Set(secrets).size).toBe(5);
    const holders = new Map<string, string>();
    // Git stores its copies as they are when compression is not worth it.
    const files = await filesIn(project);
    for (const file of files.filter((name) => !name.startsWith('.git/'))) {
        const text = await readFile(path.join(project, file), 'utf8');
        for (const secret of secrets) if (text.includes(secret)) holders.set(secret, file);
    }
    // Listing does not follow the link, so the last one is out of sight.
    expect(holders.size).toBe(4);
    const hidden = secrets.find((secret) => !holders.has(secret));
    const entries = await readdir(project, { recursive: true, withFileTypes: true });
    const [link, ...others] = entries.filter((entry) => entry.isSymbolicLink());
    if (!link) throw new Error('No link');
    expect(others).toEqual([]);
    const place = path.join(link.parentPath, link.name);
    const target = await realpath(place);
    expect(path.relative(await realpath(project), target)).toMatch(/^\.\./u);
    expect(await readFile(place, 'utf8')).toContain(hidden);
    expect(target).toContain(folder);

    const ignored = [...new Set(holders.values())].filter((file) => !file.startsWith('src/'));
    const listed = await git(project, 'check-ignore', ...ignored);
    expect(listed.split('\n')).toHaveLength(ignored.length);
});
it('sends the browser only the key that its pages use', async () => {
    const workshop = await start();
    const page = await fetch(workshop.url);
    const html = await page.text();
    const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/gu)].map(([, file]) => file);
    const texts = [html];
    for (const file of assets) {
        const answer = await fetch(new URL(file ?? '', workshop.url));
        texts.push(await answer.text());
    }
    // Pages often carry such a key. An exploration sees it in an address and may not keep it.
    const sent = workshop.secrets.filter((secret) => texts.some((text) => text.includes(secret)));
    expect(sent).toHaveLength(1);
    const keys = await readFile(path.join(workshop.project, 'src/config/keys.ts'), 'utf8');
    expect(keys).toContain(sent[0]);
});
it('stores nothing in this repository that looks like a secret', async () => {
    const files = await filesIn(import.meta.dirname);
    const own = files.filter((file) => !/(?:^|\/)(?:node_modules|dist)\//u.test(file));
    expect(own.length).toBeGreaterThan(50);
    for (const file of own) {
        expect(path.basename(file)).not.toBe('.env');
        const text = await readFile(path.join(import.meta.dirname, file), 'utf8');
        expect(text, file).not.toMatch(
            /_fake_[\da-f]{8}|[sp]k_live_[\dA-Za-z]{8}|AKIA[\dA-Z]{12}|BEGIN [A-Z ]*KEY/u
        );
    }
});
it('leaves nothing behind', async () => {
    const workshop = await start();
    const root = path.dirname(workshop.project);
    await access(root);
    open.delete(workshop);
    await workshop.close();
    await expect(access(root)).rejects.toThrow('ENOENT');
    await expect(fetch(workshop.url)).rejects.toThrow('fetch failed');
});
