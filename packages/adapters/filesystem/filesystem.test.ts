import { beforeEach, afterEach, expect, it } from 'vitest';
import {
    mkdir,
    mkdtemp,
    readFile,
    readdir,
    rm,
    symlink,
    utimes,
    writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { FileSystemAdapter } from './index.js';

let root: string;
let files: FileSystemAdapter;
const input = {
    serviceId: 'alpha',
    runId: 'trial',
    capturedAt: 123,
    kind: 'snapshot' as const,
    data: Buffer.from('{}'),
};

beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'ade-files-'));
    files = new FileSystemAdapter(root);
});
afterEach(async () => {
    await rm(root, { recursive: true, force: true });
});

it('deduplicates within the run but preserves capture identity and other services', async () => {
    const [a, b] = await Promise.all([
        files.save(input),
        files.save({ ...input, capturedAt: 234 }),
    ]);
    const c = await files.save({ ...input, serviceId: 'bravo' });
    expect(a.path).toEqual(b.path);
    expect(a.id).not.toEqual(b.id);
    expect(await files.check(a)).toEqual(a);
    const file = path.join(root, 'alpha', 'trial', a.path);
    expect(await readdir(path.dirname(file))).toEqual([path.basename(file)]);
    await writeFile(file, '[]');
    expect(await files.check(a)).toMatchObject({ missing: true });
    await rm(file);
    expect(await files.check(b)).toMatchObject({ missing: true });
    expect(await files.check(c)).toEqual(c);
    expect(await files.check({ ...c, expiresAt: 1 })).toMatchObject({ missing: true });
});

it('publishes offline artifacts alongside their evidence and returns absolute paths', async () => {
    const shot = await files.save({ ...input, kind: 'screenshot', data: Buffer.from([1, 2, 3]) });
    const result = await files.publish(input.serviceId, input.runId, [
        { name: 'index.html', content: 'html' },
        { name: 'feature-map.json', content: '{}' },
    ]);
    const run = path.join(root, 'alpha', 'trial');
    expect(result).toEqual([path.join(run, 'index.html'), path.join(run, 'feature-map.json')]);
    expect(await readFile(path.join(run, 'index.html'), 'utf8')).toBe('html');
    expect(await readFile(path.join(run, shot.path))).toEqual(Buffer.from([1, 2, 3]));
});

it('names who collected the evidence', async () => {
    const own = await files.save({ ...input, kind: 'source' });
    expect(own).toMatchObject({ kind: 'source', collector: 'source-v1' });
    expect(own.path).toMatch(/\.json$/u);
    expect(await files.read(own)).toEqual(Buffer.from(input.data));
    expect(await files.save(input)).toMatchObject({ collector: 'playwright-v1' });
});

it('rejects traversal, symlinks, unmasked evidence and duplicate report paths', async () => {
    const a = await files.save(input);
    await expect(files.save({ ...input, serviceId: '..' })).rejects.toThrow();
    await expect(files.check({ ...a, path: '../escape.png' })).rejects.toThrow();
    await expect(files.check({ ...a, masked: false })).rejects.toThrow();
    const index = { name: 'index.html', content: '' };
    await expect(files.publish('alpha', '..', [index])).rejects.toThrow();
    await expect(
        files.publish('alpha', 'trial', [{ ...index, name: '../bad.json' }])
    ).rejects.toThrow();
    await expect(files.publish('alpha', 'trial', [index, index])).rejects.toThrow();
    await symlink(path.join(root, 'alpha'), path.join(root, 'evil'));
    await expect(files.save({ ...input, serviceId: 'evil' })).rejects.toThrow();
    expect(await files.check({ ...a, serviceId: 'evil' })).toMatchObject({ missing: true });
});

const hour = 3_600_000;
async function age(file: string, ms = 2 * hour): Promise<void> {
    const then = new Date(Date.now() - ms);
    await utimes(file, then, then);
}

it('collects only unreferenced evidence of one run after the grace period', async () => {
    const run = path.join(root, 'alpha', 'trial');
    const [kept, orphan, recent] = await Promise.all(
        ['kept', 'orphan', 'recent'].map((data) =>
            files.save({ ...input, data: Buffer.from(data) })
        )
    );
    const other = await files.save({ ...input, runId: 'other', data: Buffer.from('orphan') });
    if (!kept || !orphan || !recent) throw new Error('Missing capture');
    const draft = `${orphan.path}.00000000-0000-4000-8000-000000000000.tmp`;
    const target = path.join(root, 'outside.json');
    const link = path.join(run, 'evidence', 'b'.repeat(64) + '.json');
    await writeFile(path.join(run, draft), 'partial');
    await writeFile(path.join(run, 'evidence', 'notes.txt'), 'foreign');
    await writeFile(target, 'outside');
    await symlink(target, link);
    await Promise.all(
        [kept.path, orphan.path, draft, 'evidence/notes.txt', `../other/${other.path}`].map(
            async (name) => {
                await age(path.join(run, name));
            }
        )
    );
    await age(target);
    await files.publish('alpha', 'trial', [{ name: 'index.html', content: 'html' }]);
    const removed = await files.collectOrphans('alpha', 'trial', [kept.path], hour);
    expect(removed.toSorted()).toEqual([orphan.path, draft].toSorted());
    const left = await readdir(path.join(run, 'evidence'));
    expect(left.toSorted()).toEqual(
        [kept.path, recent.path, link, 'notes.txt'].map((name) => path.basename(name)).toSorted()
    );
    expect(await readFile(target, 'utf8')).toBe('outside');
    expect(await files.check(kept)).toEqual(kept);
    expect(await files.check(orphan)).toMatchObject({ missing: true });
    expect(await files.check(other)).toEqual(other);
    expect(await readFile(path.join(run, 'index.html'), 'utf8')).toBe('html');
    expect(await files.collectOrphans('alpha', 'trial', [kept.path], hour)).toEqual([]);
});

it('restarts the grace period when a save reuses an orphan', async () => {
    const first = await files.save(input);
    await age(path.join(root, 'alpha', 'trial', first.path));
    const second = await files.save(input);
    expect(await files.collectOrphans('alpha', 'trial', [], hour)).toEqual([]);
    expect(await files.check(second)).toEqual(second);
});

it('refuses unsafe orphan requests without deleting anything', async () => {
    const a = await files.save(input);
    const file = path.join(root, 'alpha', 'trial', a.path);
    await age(file);
    for (const [serviceId, references, grace] of [
        ['..', [], 0],
        ['alpha', [path.basename(a.path)], 0],
        ['alpha', [file], 0],
        ['alpha', [], -1],
        ['alpha', [], Number.NaN],
    ] as const) {
        await expect(files.collectOrphans(serviceId, 'trial', references, grace)).rejects.toThrow(
            /Invalid/
        );
    }
    await mkdir(path.join(root, 'linked', 'trial'), { recursive: true });
    await symlink(path.dirname(file), path.join(root, 'linked', 'trial', 'evidence'));
    await expect(files.collectOrphans('linked', 'trial', [], 0)).rejects.toThrow(/Unsafe/);
    expect(await files.collectOrphans('alpha', 'unknown', [], 0)).toEqual([]);
    expect(await files.check(a)).toEqual(a);
});

it('names a capture after its format, whichever version took it', async () => {
    const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')]);
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (const [data, name] of [
        [webp, /^evidence\/[a-f\d]{64}\.webp$/u],
        [png, /^evidence\/[a-f\d]{64}\.png$/u],
    ] as const) {
        const shot = await files.save({ ...input, kind: 'screenshot', data });
        expect(shot).toMatchObject({ path: expect.stringMatching(name) as string, masked: true });
        expect(await files.check(shot)).toEqual(shot);
        expect(await files.read(shot)).toEqual(data);
    }
});
