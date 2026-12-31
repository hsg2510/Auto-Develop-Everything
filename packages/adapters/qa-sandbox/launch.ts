import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { Writable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { bubblewrap, BWRAP, filterFor } from './bubblewrap.js';
import { guestScript } from './guest.js';

// Node.js refuses files and programs by itself. The operating system refuses them once more, and
// it is the only one of the two that also refuses the network.
const seatbelt = `
(version 1)
(allow default)
(deny network*)
(deny mach-lookup)
(deny file-write*)
(deny file-read-data (subpath "/"))
(deny process-fork)
(deny process-exec)
(allow process-exec (literal (param "BIN")))
(allow file-read-data
  (literal "/") (subpath (param "NODE")) (subpath (param "SCOPE"))
  (subpath "/System/Library") (subpath "/usr/lib") (subpath "/usr/share")
  (subpath "/opt/homebrew/Cellar") (subpath "/opt/homebrew/opt")
  (subpath "/usr/local/Cellar") (subpath "/usr/local/opt")
  (subpath "/dev") (subpath "/private/var/db"))
(allow file-write* (literal "/dev/null"))
`;

export interface Launch {
    readonly cwd: string;
    readonly program: string;
    readonly args: readonly string[];
    /** Which system calls the program may make. It reads them from the fourth file descriptor. */
    readonly filter?: Uint8Array;
}
/** Whether this computer has a program that takes files and the network away from a process. */
export function confinable(): boolean {
    if (process.platform === 'darwin') return true;
    if (process.platform !== 'linux') return false;
    return filterFor(process.arch) !== undefined && existsSync(BWRAP);
}
function seatbelted(bin: string, scope: string): readonly string[] {
    const node = path.dirname(path.dirname(bin));
    const names = { BIN: bin, NODE: node, SCOPE: scope };
    const given = Object.entries(names).flatMap(([name, value]) => ['-D', `${name}=${value}`]);
    return [...given, '-p', seatbelt];
}
/** Starts Node.js so that it reaches nothing but the files of the agent. */
export function confined(folder: string): Launch {
    if (!confinable()) throw new Error('sandbox-unavailable');
    const scope = realpathSync(folder);
    const bin = realpathSync(process.execPath);
    const command = [
        bin,
        '--permission',
        '--allow-fs-read=' + scope,
        '--disallow-code-generation-from-strings',
        '--max-old-space-size=256',
        '--no-warnings',
        '--input-type=module',
        '--eval',
        guestScript,
        pathToFileURL(scope).href + '/',
    ];
    if (process.platform === 'darwin') {
        const args = [...seatbelted(bin, scope), ...command];
        return { cwd: scope, program: '/usr/bin/sandbox-exec', args };
    }
    const filter = filterFor(process.arch);
    if (!filter) throw new Error('sandbox-unavailable');
    return { cwd: scope, program: BWRAP, args: [...bubblewrap(bin, scope), ...command], filter };
}
/** Runs the program itself, without a shell and without the environment of this process. */
export function started({ cwd, program, args, filter }: Launch): ChildProcess {
    const usual = ['pipe', 'pipe', 'ignore'] as const;
    const stdio = filter === undefined ? [...usual] : [...usual, 'pipe' as const];
    const child = spawn(program, args, { cwd, env: {}, stdio });
    const rules = child.stdio[3];
    if (rules instanceof Writable) {
        // A program that ends early is noticed by its end.
        rules.on('error', () => null);
        rules.end(filter);
    }
    return child;
}
