import { realpathSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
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
}
/** Only macOS has the program that takes the network away from a process. */
export function confinable(): boolean {
    return process.platform === 'darwin';
}
/** Starts Node.js so that it reaches nothing but the files of the agent. */
export function confined(folder: string): Launch {
    if (!confinable()) throw new Error('sandbox-unavailable');
    const scope = realpathSync(folder);
    const bin = realpathSync(process.execPath);
    const node = path.dirname(path.dirname(bin));
    const names = { BIN: bin, NODE: node, SCOPE: scope };
    return {
        cwd: scope,
        program: '/usr/bin/sandbox-exec',
        args: [
            ...Object.entries(names).flatMap(([name, value]) => ['-D', `${name}=${value}`]),
            '-p',
            seatbelt,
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
        ],
    };
}
