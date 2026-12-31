import { existsSync } from 'node:fs';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { ProjectApps } from './index.js';

let base: string;
let apps: ProjectApps;
beforeEach(async () => {
    base = await realpath(await mkdtemp(path.join(os.tmpdir(), 'ade-app-')));
    apps = new ProjectApps(path.join(base, 'home'));
});
afterEach(() => rm(base, { recursive: true, force: true }));
function alive(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
}
async function command(source: string, timeoutMs = 10_000) {
    await writeFile(path.join(base, 'app.mjs'), source);
    return { command: ['node', 'app.mjs'], timeoutMs };
}

it('ADE-PROJECT-16 gives the address and ends the command with its children', async () => {
    const source = `
        import { spawn } from 'node:child_process';
        import { writeFileSync } from 'node:fs';
        const child = spawn(process.execPath, ['-e', 'process.on("SIGTERM", () => {}); setInterval(() => {}, 1000)']);
        writeFileSync('seen.json', JSON.stringify({ pid: child.pid, own: process.pid, folder: process.env.ADE_APP_DIR }));
        writeFileSync(process.env.ADE_APP_DIR + '/data', 'x');
        console.log('starting');
        console.log(JSON.stringify({ url: 'http://127.0.0.1:1/#token=once' }));
        setInterval(() => {}, 1000);
    `;
    const app = await apps.start(base, await command(source));
    expect(app.url).toBe('http://127.0.0.1:1/#token=once');
    const seen = JSON.parse(await readFile(path.join(base, 'seen.json'), 'utf8')) as {
        pid: number;
        own: number;
        folder: string;
    };
    expect(seen.folder.startsWith(path.join(base, 'home/projects'))).toBe(true);
    expect(existsSync(path.join(seen.folder, 'data'))).toBe(true);
    await app.stop();
    await expect.poll(() => alive(seen.pid) || alive(seen.own)).toBe(false);
    expect(existsSync(seen.folder)).toBe(false);
});
it.each([
    ['ends first', 'process.exit(3)', 10_000, 'Project app ended: 3'],
    ['says nothing', 'setInterval(() => {}, 1000)', 1000, 'Project app timeout'],
])('ADE-PROJECT-16 refuses a command that %s', async (_name, source, timeout, message) => {
    await expect(apps.start(base, await command(source, timeout))).rejects.toThrow(message);
});
it('ADE-PROJECT-16 refuses a program that does not exist and stops when it is told to', async () => {
    const missing = { command: ['./not-there'], timeoutMs: 5000 };
    await expect(apps.start(base, missing)).rejects.toThrow('Project app missing');
    const abort = new AbortController();
    const waiting = apps.start(base, await command('setInterval(() => {}, 1000)'), abort.signal);
    setTimeout(() => {
        abort.abort();
    }, 300);
    await expect(waiting).rejects.toThrow('Project app cancelled');
});
