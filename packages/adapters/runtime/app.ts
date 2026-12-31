import { spawn, type ChildProcess } from 'node:child_process';
import { rmSync } from 'node:fs';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import type { AppCommand } from '@ade/contracts';
import type { ProjectAppPort, RunningApp } from '@ade/ports';
import { projectKey } from './launcher.js';

const PATIENCE = 10_000;

function addressIn(line: string): string | undefined {
    try {
        const value: unknown = JSON.parse(line);
        const found = typeof value === 'object' && value !== null && 'url' in value && value.url;
        return typeof found === 'string' ? found : undefined;
    } catch {
        // Whatever else the command prints is none of our business.
        return undefined;
    }
}
/** The command leads a group of its own, so that nothing it has started outlives it. */
function tell(child: ChildProcess, signal: NodeJS.Signals): void {
    if (child.pid === undefined) return;
    try {
        if (process.platform === 'win32') child.kill(signal);
        else process.kill(-child.pid, signal);
    } catch {
        // The group has ended already.
    }
}
function ended(child: ChildProcess): Promise<void> {
    return new Promise((resolve) => {
        if (child.exitCode !== null || child.signalCode !== null) resolve();
        else
            child.once('exit', () => {
                resolve();
            });
    });
}
/** Its output may hold the way to sign in. Nothing of it is ever shown. */
function addressOf(child: ChildProcess, timeoutMs: number, signal?: AbortSignal): Promise<string> {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            reject(new Error('Project app timeout'));
        }, timeoutMs);
        const fail = (message: string) => {
            clearTimeout(timer);
            reject(new Error(message));
        };
        signal?.addEventListener('abort', () => {
            fail('Project app cancelled');
        });
        child.once('error', () => {
            fail('Project app missing');
        });
        child.once('exit', (code) => {
            fail(`Project app ended: ${String(code ?? 'signal')}`);
        });
        if (!child.stdout) return;
        // Reads on after the address, because a full pipe would stop the service.
        createInterface({ input: child.stdout }).on('line', (line) => {
            const url = addressIn(line);
            if (url === undefined) return;
            clearTimeout(timer);
            resolve(url);
        });
    });
}

function launch(command: readonly string[], cwd: string, folder: string): ChildProcess {
    const [program = '', ...args] = command;
    return spawn(program === 'node' ? process.execPath : program, args, {
        cwd,
        env: { ...process.env, ADE_APP_DIR: folder },
        stdio: ['ignore', 'pipe', 'inherit'],
        detached: process.platform !== 'win32',
    });
}

/**
 * Cleans up when this process cannot wait any more, and then lets it end as it would have. The first
 * Ctrl+C asks for an orderly end, which is up to the caller. Returns a way to call this off.
 */
function beforeDeath(clean: () => void): () => void {
    const signals = ['SIGHUP', 'SIGINT', 'SIGTERM'] as const;
    let asked = false;
    const end = (signal: NodeJS.Signals) => {
        if (signal !== 'SIGHUP' && !asked) {
            asked = true;
            return;
        }
        clean();
        off();
        process.kill(process.pid, signal);
    };
    const off = () => {
        process.off('exit', clean);
        for (const signal of signals) process.off(signal, end);
    };
    process.once('exit', clean);
    for (const signal of signals) process.on(signal, end);
    return off;
}

/** Runs the command that a project has chosen, in a group and with a folder of its own. */
export class ProjectApps implements ProjectAppPort {
    constructor(private readonly home: string) {}
    async start(project: string, app: AppCommand, signal?: AbortSignal): Promise<RunningApp> {
        const root = await realpath(project);
        const temporary = path.join(this.home, 'projects', projectKey(root), 'tmp');
        await mkdir(temporary, { recursive: true, mode: 0o700 });
        const folder = await mkdtemp(path.join(temporary, 'app-'));
        const child = launch(app.command, root, folder);
        const kill = () => {
            tell(child, 'SIGKILL');
        };
        const outlived = beforeDeath(() => {
            kill();
            rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
        });
        const stop = async () => {
            tell(child, 'SIGTERM');
            const late = setTimeout(kill, PATIENCE);
            if (child.pid !== undefined) await ended(child);
            clearTimeout(late);
            // The leader has gone. Children that ignored the first signal have not.
            kill();
            await rm(folder, { recursive: true, force: true });
            outlived();
        };
        try {
            return { url: await addressOf(child, app.timeoutMs, signal), stop };
        } catch (error) {
            await stop();
            throw error;
        }
    }
}
