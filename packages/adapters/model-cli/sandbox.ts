import { existsSync, realpathSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import type { Launch } from './process.js';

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
/** Starts the CLI so that it reaches nothing but its folder, itself and the network. */
export function confine({ cwd, bin, env, readable }: Confinement): Launch {
    const more = '(allow file-read-data (literal (param "FILE")))\n';
    const file = readable === undefined ? [] : ['-D', 'FILE=' + readable];
    const profile = readable === undefined ? seatbelt : seatbelt + more;
    return {
        cwd,
        program: '/usr/bin/sandbox-exec',
        args: ['-D', 'BIN=' + bin, '-D', 'SCOPE=' + cwd, ...file, '-p', profile, bin],
        env: { PATH: '/usr/bin:/bin', HOME: cwd, TMPDIR: cwd, ...env },
    };
}
/** Only macOS has the program that the confinement needs. */
export function confinable(): boolean {
    return process.platform === 'darwin';
}

export async function inFolder<T>(work: (cwd: string) => Promise<T>): Promise<T> {
    const cwd = await mkdtemp('/private/tmp/ade-model-');
    try {
        return await work(cwd);
    } finally {
        await rm(cwd, { recursive: true, force: true });
    }
}

/** The installed command itself. A copy that a project brings along is never started. */
export function installed(command: string): string | undefined {
    const folder = (process.env['PATH'] ?? '')
        .split(path.delimiter)
        .find(
            (p) =>
                path.isAbsolute(p) &&
                !p.includes('/node_modules/') &&
                existsSync(path.join(p, command))
        );
    return folder === undefined ? undefined : realpathSync(path.join(folder, command));
}
