import { existsSync } from 'node:fs';
import { arch } from 'node:os';
import path from 'node:path';
import { confine, inFolder, installed, platformFile, type Launch } from '@ade/model-cli';
import { TOKEN } from './token.js';

/**
 * npm replaces the command of its package with the native program after the installation. Without
 * that step only the package for this platform has the program.
 */
export function nativeClaude(): string {
    const executable = installed('claude');
    if (executable === undefined) throw new Error('Claude is not installed');
    if (process.platform !== 'linux' || !executable.endsWith('/claude-code/bin/claude.exe'))
        return executable;
    const owner = path.dirname(path.dirname(executable));
    const glibc = ['/lib64/ld-linux-x86-64.so.2', '/lib/ld-linux-aarch64.so.1'];
    const plain = 'claude-code-linux-' + arch();
    const names = [plain, plain + '-musl'];
    if (!glibc.some((loader) => existsSync(loader))) names.reverse();
    const [first] = names.flatMap((name) => platformFile(owner, name, 'claude') ?? []);
    return first ?? executable;
}

/** Without its home folder Claude finds no settings, and the token is all that it can sign in with. */
export async function isolated<T>(run: (launch: Launch) => Promise<T>, token: string): Promise<T> {
    const bin = nativeClaude();
    return inFolder((cwd) => {
        const env = {
            [TOKEN]: token,
            CLAUDE_CODE_TMPDIR: cwd,
            CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
            DISABLE_AUTOUPDATER: '1',
        };
        return run(confine({ cwd, bin, env }));
    });
}
