import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';

const run = promisify(execFile);
// The repository belongs to somebody else. Its configuration must not start any program.
const settings = [
    'core.fsmonitor=false',
    'core.hooksPath=/dev/null',
    'core.untrackedCache=false',
    'core.attributesFile=/dev/null',
    'log.showSignature=false',
    'diff.external=',
    'protocol.allow=never',
    'maintenance.auto=false',
    'gc.auto=0',
].flatMap((setting) => ['-c', setting]);
const quiet = ['--no-ext-diff', '--no-textconv'];
const MAX_COMMITS = 3000;

function environment(): NodeJS.ProcessEnv {
    return {
        PATH: process.env['PATH'],
        LC_ALL: 'C',
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_TERMINAL_PROMPT: '0',
        GIT_OPTIONAL_LOCKS: '0',
        GIT_NO_LAZY_FETCH: '1',
        GIT_NO_REPLACE_OBJECTS: '1',
    };
}
export interface Commit {
    readonly commit: string;
    readonly at: number;
}

/** Reads a repository without running its hooks, filters or helpers and without writing to it. */
export class GitReader {
    constructor(private readonly root: string) {}
    async #git(...args: readonly string[]): Promise<string> {
        const options = ['--no-pager', '--no-optional-locks', ...settings];
        const { stdout } = await run('git', [...options, ...args], {
            cwd: this.root,
            env: environment(),
            maxBuffer: 128 * 1024 * 1024,
            timeout: 60_000,
        });
        return stdout;
    }
    async #commit(name: string): Promise<string | null> {
        try {
            const args = ['--verify', '--quiet', '--end-of-options', name + '^{commit}'];
            const found = await this.#git('rev-parse', ...args);
            return /^[a-f\d]{40,64}$/u.test(found.trim()) ? found.trim() : null;
        } catch {
            return null;
        }
    }
    /** Null outside of a repository and before the first commit. */
    async head(): Promise<string | null> {
        return this.#commit('HEAD');
    }
    async resolve(name: string): Promise<string | null> {
        return this.#commit(name);
    }
    /** Files that the project keeps or would keep. Undefined outside of a repository. */
    async files(): Promise<readonly string[] | undefined> {
        try {
            const list = await this.#git('ls-files', '-z', '-co', '--exclude-standard', '--', '.');
            return [...new Set(list.split('\0').filter((file) => file !== ''))];
        } catch {
            return undefined;
        }
    }
    /** Object names of the files in a commit. Links and submodules are left out. */
    async tree(commit: string): Promise<ReadonlyMap<string, string>> {
        const list = await this.#git('ls-tree', '-r', '-z', commit, '--', '.');
        const entries = list.split('\0').flatMap((line) => {
            const match = /^100\d{3} blob ([a-f\d]+)\t(.+)$/su.exec(line);
            const [, hash, file] = match ?? [];
            return hash !== undefined && file !== undefined ? [[file, hash] as const] : [];
        });
        return new Map(entries);
    }
    /** Files that differ between two commits. */
    async between(older: string, newer: string): Promise<ReadonlySet<string>> {
        const args = [...quiet, '--name-only', '-z', '--no-renames', '--relative'];
        const list = await this.#git('diff', ...args, older, newer, '--', '.');
        return new Set(list.split('\0').filter((file) => file !== ''));
    }
    /** The last commit that touched each file. */
    async history(): Promise<ReadonlyMap<string, Commit>> {
        const format = '--format=%x01%H %ct%x01';
        const limits = ['--max-count=' + String(MAX_COMMITS), '--no-renames', '--relative'];
        const args = [...quiet, '-m', '--first-parent', '--name-only', '-z', ...limits];
        const log = await this.#git('log', format, ...args, '--', '.');
        const parts = log.split('\u0001');
        const found = new Map<string, Commit>();
        for (let index = 1; index + 1 < parts.length; index += 2) {
            const [commit = '', seconds = ''] = (parts[index] ?? '').split(' ');
            const files = (parts[index + 1] ?? '').split(/[\0\n]/u).filter((file) => file !== '');
            for (const file of files)
                if (!found.has(file)) found.set(file, { commit, at: Number(seconds) * 1000 });
        }
        return found;
    }
}
/** Name that Git gives to a file with this content. Computed here, because Git would run filters. */
export function blobName(data: Uint8Array, like: string): string {
    const hash = createHash(like.length === 64 ? 'sha256' : 'sha1');
    return hash
        .update('blob ' + String(data.byteLength) + '\0')
        .update(data)
        .digest('hex');
}
