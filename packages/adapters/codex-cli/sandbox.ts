import { existsSync, realpathSync } from 'node:fs';
import { symlink, writeFile } from 'node:fs/promises';
import { arch } from 'node:os';
import path from 'node:path';
import { confinable, confine, inFolder, installed, type Launch } from '@ade/model-cli';

// Resolve the npm launcher's native executable so the sandbox need not allow
// node, a shell, package scripts or any other executables.
function nativeCodex(): string {
    const executable = installed('codex');
    if (executable === undefined) throw new Error('Codex is not installed');
    if (!executable.endsWith('/codex/bin/codex.js')) return executable;
    const cpu = arch() === 'arm64' ? 'aarch64' : 'x86_64';
    const vendor = 'vendor/' + cpu + '-apple-darwin/bin/codex';
    const root = path.dirname(path.dirname(executable));
    const platform = path.join(root, 'node_modules/@openai/codex-darwin-' + arch(), vendor);
    return realpathSync(existsSync(platform) ? platform : path.join(root, vendor));
}

/** The login is only linked. Nothing that the CLI writes to it would survive the call. */
export async function isolated<T>(
    run: (launch: Launch) => Promise<T>,
    schema: Record<string, unknown>,
    auth: string
): Promise<T> {
    if (!confinable()) throw new Error('No isolation on this system');
    return inFolder(async (cwd) => {
        await symlink(auth, path.join(cwd, 'auth.json'));
        await writeFile(path.join(cwd, 'schema.json'), JSON.stringify(schema), { mode: 0o600 });
        return run(confine({ cwd, bin: nativeCodex(), readable: auth, env: { CODEX_HOME: cwd } }));
    });
}
