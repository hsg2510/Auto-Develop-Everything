import { beforeEach, afterEach, expect, it } from 'vitest';
import { mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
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
