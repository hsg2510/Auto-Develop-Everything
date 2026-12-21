import { arch, homedir } from 'node:os';
import path from 'node:path';
import { existsSync, realpathSync } from 'node:fs';
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { analysisSchema } from '@ade/contracts';
import { z } from 'zod';

// A read-only CLI sandbox still lets the model read files outside its cwd.
// Limit the entire process to its own work directory, CLI, login and OS files.
export const seatbelt = `
(version 1)
(allow default)
(deny file-read-data file-write* (subpath "/"))
(deny process-exec)
(allow process-exec (literal (param "BIN")))
(allow file-read-data
  (literal "/") (literal (param "BIN")) (literal (param "AUTH"))
  (subpath "/System/Library") (subpath "/usr/lib") (subpath "/usr/share")
  (subpath "/dev") (subpath "/private/etc") (subpath "/private/var/db")
  (subpath "/Library/Preferences"))
(allow file-write* (literal "/dev/null"))
(allow file-read-data file-write* (subpath (param "SCOPE")))
`;

// Resolve the npm launcher's native executable so the sandbox need not allow
// node, a shell, package scripts or any other executables.
function nativeCodex(): string {
    const paths = (process.env['PATH'] ?? '').split(path.delimiter);
    const folder = paths.find(
        (p) =>
            path.isAbsolute(p) && !p.includes('/node_modules/') && existsSync(path.join(p, 'codex'))
    );
    if (folder === undefined) throw new Error('CODEX_UNAVAILABLE');
    const executable = realpathSync(path.join(folder, 'codex'));
    if (!executable.endsWith('/codex/bin/codex.js')) return executable;
    const cpu = arch() === 'arm64' ? 'aarch64' : 'x86_64';
    const vendor = 'vendor/' + cpu + '-apple-darwin/bin/codex';
    const root = path.dirname(path.dirname(executable));
    const platform = path.join(root, 'node_modules/@openai/codex-darwin-' + arch(), vendor);
    return realpathSync(existsSync(platform) ? platform : path.join(root, vendor));
}

export interface Launch {
    readonly cwd: string;
    readonly program: string;
    readonly args: string[];
    readonly env: Record<string, string>;
}
function sandbox(cwd: string, auth: string): Launch {
    const bin = nativeCodex();
    return {
        cwd,
        program: '/usr/bin/sandbox-exec',
        args: ['-D', 'BIN=' + bin, '-D', 'AUTH=' + auth, '-D', 'SCOPE=' + cwd, '-p', seatbelt, bin],
        env: { PATH: '/usr/bin:/bin', HOME: cwd, CODEX_HOME: cwd, TMPDIR: cwd },
    };
}

export async function isolated<T>(run: (launch: Launch) => Promise<T>): Promise<T> {
    if (process.platform !== 'darwin') throw new Error('CODEX_ISOLATION_UNAVAILABLE');
    const auth = path.join(
        process.env['CODEX_HOME'] ?? path.join(homedir(), '.codex'),
        'auth.json'
    );
    const cwd = await mkdtemp('/private/tmp/ade-model-');
    try {
        await symlink(auth, path.join(cwd, 'auth.json'));
        const schema = z.toJSONSchema(analysisSchema);
        await writeFile(path.join(cwd, 'schema.json'), JSON.stringify(schema), { mode: 0o600 });
        return await run(sandbox(cwd, auth));
    } finally {
        await rm(cwd, { recursive: true, force: true });
    }
}
