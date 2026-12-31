import { existsSync, realpathSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { BWRAP, bubblewrap } from './bubblewrap.js';
import { execute, type Launch } from './process.js';
import { SetupRequired } from './trouble.js';

// A read-only CLI sandbox still lets the model read files outside its cwd.
// Limit the entire process to its own work directory, CLI and OS files.
export const seatbelt = `
(version 1)
(allow default)
(deny file-read-data file-write* (subpath "/"))
(deny process-exec)
(allow process-exec (literal (param "BIN")))
(allow file-read-data
  (literal "/") (literal (param "BIN"))
  (subpath "/System/Library") (subpath "/usr/lib") (subpath "/usr/share")
  (subpath "/dev") (subpath "/private/etc") (subpath "/private/var/db")
  (subpath "/Library/Preferences"))
(allow file-write* (literal "/dev/null"))
(allow file-read-data file-write* (subpath (param "SCOPE")))
`;

export interface Confinement {
    readonly cwd: string;
    readonly bin: string;
    readonly env: Readonly<Record<string, string>>;
    /** One more file that the CLI may read. */
    readonly readable?: string;
}
function seatbelted({ cwd, bin, readable }: Confinement): string[] {
    const more = '(allow file-read-data (literal (param "FILE")))\n';
    const file = readable === undefined ? [] : ['-D', 'FILE=' + readable];
    const profile = readable === undefined ? seatbelt : seatbelt + more;
    return ['-D', 'BIN=' + bin, '-D', 'SCOPE=' + cwd, ...file, '-p', profile];
}
/** Starts the CLI so that it reaches nothing but its folder, itself and the network. */
export function confine(confinement: Confinement): Launch {
    const { cwd, bin, env, readable } = confinement;
    const linux = process.platform === 'linux';
    const files = readable === undefined ? [bin] : [bin, readable];
    const rules = linux ? bubblewrap(cwd, files) : seatbelted(confinement);
    return {
        cwd,
        program: linux ? BWRAP : '/usr/bin/sandbox-exec',
        args: [...rules, bin],
        env: { PATH: '/usr/bin:/bin', HOME: cwd, TMPDIR: cwd, ...env },
    };
}
/** Whether ADE knows how to confine a CLI on this system. */
export function confinable(): boolean {
    return process.platform === 'darwin' || process.platform === 'linux';
}
/**
 * Runs a harmless program like a CLI. Many computers have bwrap but forbid what it does. If the
 * caller gave up meanwhile, that says nothing about the computer.
 */
export async function probe(signal?: AbortSignal, program = BWRAP): Promise<void> {
    const limit = AbortSignal.timeout(5000);
    const either = signal ? AbortSignal.any([signal, limit]) : limit;
    try {
        const bin = realpathSync(existsSync('/usr/bin/true') ? '/usr/bin/true' : '/bin/true');
        await inFolder((cwd) =>
            execute({ ...confine({ cwd, bin, env: {} }), program }, '', either)
        );
    } catch (error) {
        if (signal?.aborted === true) throw error;
        throw new SetupRequired('MODEL_SANDBOX_UNAVAILABLE');
    }
}
/** Rejects if nothing can be confined now. There is no other way to start a CLI. */
export async function ensureConfinement(signal?: AbortSignal): Promise<void> {
    if (!confinable()) throw new Error('No isolation on this system');
    // macOS brings its program along and allows everybody to use it.
    if (process.platform === 'linux') await probe(signal);
}

export async function inFolder<T>(work: (cwd: string) => Promise<T>): Promise<T> {
    // TMPDIR may point into a project. The sandboxes compare real paths, and /tmp is a link on macOS.
    const cwd = await mkdtemp(path.join(realpathSync('/tmp'), 'ade-model-'));
    try {
        return await work(cwd);
    } finally {
        // A CLI that was just killed may still be writing.
        await rm(cwd, { recursive: true, force: true, maxRetries: 5 });
    }
}
