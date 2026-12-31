import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect, test } from '@playwright/test';
import { startSchool } from '../support/school.js';

const entry = path.resolve('apps/cli/dist/index.js');
interface Answer {
    readonly runId: string;
    readonly status: string;
}

test('LOGIN-WINDOW-05 tells the user how to sign in when a website only offers a login', async () => {
    const school = await startSchool();
    const root = await mkdtemp(path.join(tmpdir(), 'ade-login-'));
    const run = async (...args: readonly string[]) => {
        const command = [entry, ...args, '--data-dir', root];
        const { stdout, stderr } = await promisify(execFile)(process.execPath, command, {
            cwd: root,
            timeout: 60_000,
        });
        return { answer: JSON.parse(stdout) as Answer, said: stderr };
    };
    try {
        const place = ['--allow-local', '--environment', 'production', '--no-ai'];
        const first = await run('explore', school.origin + '/', '--profile', 'test', ...place);
        const { runId } = first.answer;
        expect(first.answer.status).toBe('Waiting');
        const [, requestId = ''] = /ade resolve (\S+) --login/u.exec(first.said) ?? [];
        expect(requestId).not.toBe('');
        expect(first.said).toContain('ade resume ' + runId);
        expect(first.said).toContain('--defer');

        if (process.platform === 'linux') {
            const command = [entry, 'resolve', requestId, '--login', '--data-dir', root];
            const env = { ...process.env, DISPLAY: '' };
            await expect(
                promisify(execFile)(process.execPath, command, { cwd: root, env })
            ).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining('DISPLAY') });
        }

        // Putting the login off is an answer as well, and nobody is asked twice.
        await run('resolve', requestId, '--defer');
        const last = await run('resume', runId);
        expect(last.answer.status).toBe('Finished');
        expect(last.said).not.toContain('ade resolve');

        const refused = await run('explore', school.origin + '/', ...place, '--no-login');
        expect(refused.answer.status).toBe('Finished');
        expect(refused.said).toBe('');
        expect(school.writes).toEqual([]);
    } finally {
        school.close();
        await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
});
