import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, it } from 'vitest';
import { seatbelt } from './sandbox.js';

it.skipIf(process.platform !== 'darwin')(
    'the OS permits the isolated schema but blocks repository files and sibling directories',
    async () => {
        const dir = await mkdtemp('/private/tmp/ade-sandbox-test-');
        try {
            const sample = path.join(dir, 'schema.json');
            await writeFile(sample, 'example');
            const read = (target: string) =>
                spawnSync(
                    '/usr/bin/sandbox-exec',
                    [
                        '-D',
                        'BIN=/bin/cat',
                        '-D',
                        'SCOPE=' + dir,
                        '-D',
                        'AUTH=' + path.join(dir, 'fake-auth'),
                        '-p',
                        seatbelt,
                        '/bin/cat',
                        target,
                    ],
                    { encoding: 'utf8', cwd: dir, env: {} }
                );
            expect(read(sample).stdout).toBe('example');
            const blocked = read(path.join(import.meta.dirname, 'index.ts'));
            expect(blocked.status).toBe(1);
            expect(blocked.stdout).toBe('');
            expect(blocked.stderr).toContain('Operation not permitted');
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    }
);
