import { spawn, type ChildProcess } from 'node:child_process';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { attemptSchema, reportSchema, type Attempt, type ReportView } from '@ade/contracts';
import { startPortal, type Portal, type PortalOptions } from '@ade/fixture-web';

const entry = path.resolve('apps/cli/dist/index.js');
const crash = pathToFileURL(path.resolve('tests/e2e/support/crash.ts')).href;
export type CrashPoint = 'reserved' | 'dispatching' | 'acted';
export interface Request {
    readonly requestId: string;
    readonly kind: string;
    readonly status: string;
    readonly guide: string;
}
/** What a receipt and the summary of pause, requests and resolve have in common. */
export interface Answer {
    readonly serviceId: string;
    readonly runId: string;
    readonly status: string;
    readonly requests: readonly Request[];
}
function record(raw: unknown): Readonly<Record<string, unknown>> {
    if (typeof raw !== 'object' || raw === null) throw new Error('Expected an object');
    return { ...raw };
}
function text(raw: Readonly<Record<string, unknown>>, key: string): string {
    const value = raw[key];
    if (typeof value !== 'string') throw new Error('Expected text: ' + key);
    return value;
}
function readAnswer(output: string): Answer {
    const raw = record(JSON.parse(output));
    const requests: readonly unknown[] = Array.isArray(raw['requests']) ? raw['requests'] : [];
    return {
        serviceId: text(raw, 'serviceId'),
        runId: text(raw, 'runId'),
        status: text(raw, 'status'),
        requests: requests.map((item) => {
            const request = record(item);
            return {
                requestId: text(request, 'requestId'),
                kind: text(request, 'kind'),
                status: text(request, 'status'),
                guide: text(request, 'guide'),
            };
        }),
    };
}
export interface Exit {
    readonly code: number | null;
    readonly signal: NodeJS.Signals | null;
    readonly stdout: string;
    readonly stderr: string;
}
interface Launch {
    readonly crash?: CrashPoint;
    /** Test account for the login. With false the CLI has to ask the user. */
    readonly account?: 'member' | 'staff' | false;
}

/** A private service, a private data directory and as many terminals as a test needs. */
export class Terminal {
    readonly #running = new Set<ChildProcess>();
    private constructor(
        readonly portal: Portal,
        readonly root: string
    ) {}
    static async open(options?: PortalOptions): Promise<Terminal> {
        const root = await mkdtemp(path.join(tmpdir(), 'ade-terminal-'));
        return new Terminal(await startPortal(options), root);
    }
    async [Symbol.asyncDispose](): Promise<void> {
        for (const child of this.#running) child.kill('SIGKILL');
        await this.portal.close();
        if (process.env['ADE_KEEP_DATA'] !== undefined) {
            process.stdout.write('    data kept in ' + this.root + '\n');
            return;
        }
        await rm(this.root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }

    /** Starts one `ade` process. The caller can kill it or wait for its end. */
    launch(
        args: readonly string[],
        how: Launch = {}
    ): { process: ChildProcess; exit: Promise<Exit> } {
        const { id, secret } = this.portal.accounts[how.account === 'staff' ? 'staff' : 'member'];
        const { ADE_LOGIN_ID: _i, ADE_LOGIN_SECRET: _s, ...env } = process.env;
        const child = spawn(
            process.execPath,
            [...(how.crash ? ['--import', crash] : []), entry, ...args, '--data-dir', this.root],
            {
                cwd: this.root,
                stdio: ['ignore', 'pipe', 'pipe'],
                env: {
                    ...env,
                    ...(how.account === false
                        ? {}
                        : { ADE_LOGIN_ID: id, ADE_LOGIN_SECRET: secret }),
                    ...(how.crash ? { ADE_TEST_CRASH: how.crash } : {}),
                },
            }
        );
        this.#running.add(child);
        const text = { stdout: '', stderr: '' };
        child.stdout.setEncoding('utf8').on('data', (chunk: string) => (text.stdout += chunk));
        child.stderr.setEncoding('utf8').on('data', (chunk: string) => (text.stderr += chunk));
        const exit = new Promise<Exit>((resolve, reject) => {
            child.once('error', reject);
            child.once('close', (code, signal) => {
                this.#running.delete(child);
                resolve({ code, signal, ...text });
            });
        });
        return { process: child, exit };
    }
    explore(
        options: readonly string[] = [],
        how?: Launch,
        page = '/projects'
    ): ReturnType<Terminal['launch']> {
        const scope = ['--profile', 'test', '--allow-local', '--environment', 'sandbox'];
        const rights = ['--isolated', '--allow', 'input,unknown,create,update,delete'];
        const args = ['explore', this.portal.url + page, ...scope, ...rights, '--no-ai'];
        return this.launch([...args, '--login-role', 'member', ...options], how);
    }
    /** Runs one command to its end and reads what it printed. */
    async ask(args: readonly string[], how?: Launch): Promise<Answer> {
        return this.read(await this.launch(args, how).exit);
    }
    read({ code, stdout, stderr }: Exit): Answer {
        if (code !== 0) throw new Error(`ade failed: ${stderr.trim()}`);
        return readAnswer(stdout);
    }
    async view({ serviceId, runId }: Answer): Promise<ReportView> {
        const file = path.join(this.root, serviceId, runId, 'feature-map.json');
        return reportSchema.parse(JSON.parse(await readFile(file, 'utf8')));
    }

    query(sql: string, ...values: SQLInputValue[]): readonly Record<string, unknown>[] {
        const db = new DatabaseSync(path.join(this.root, 'ade.sqlite'), { readOnly: true });
        try {
            return db.prepare(sql).all(...values);
        } finally {
            db.close();
        }
    }
    change(sql: string): void {
        const db = new DatabaseSync(path.join(this.root, 'ade.sqlite'));
        try {
            db.exec('PRAGMA busy_timeout=3000');
            db.exec(sql);
        } finally {
            db.close();
        }
    }
    /** Attempts as stored, while another process may still be adding to them. */
    attempts(): readonly Attempt[] {
        return this.query('SELECT payload FROM attempt ORDER BY rowid').map(({ payload }) =>
            attemptSchema.parse(JSON.parse(String(payload)))
        );
    }
    get runId(): string {
        const id = this.query('SELECT id FROM run')[0]?.['id'];
        if (typeof id !== 'string') throw new Error('No run');
        return id;
    }
    /** Waits until the stored run satisfies the condition. A finished process ends the wait. */
    async until(what: string, child: ChildProcess, condition: () => boolean): Promise<void> {
        while (child.exitCode === null && child.signalCode === null) {
            try {
                if (condition()) return;
            } catch {
                // The database appears a moment after the process starts.
            }
            await delay(50);
        }
        throw new Error('The run ended before: ' + what);
    }
}
