import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { parseEnv, promisify } from 'node:util';
import { LoginRequired } from '@ade/model-cli';

const run = promisify(execFile);
export const TOKEN = 'CLAUDE_CODE_OAUTH_TOKEN';
const files = ['.env.local', '.env'] as const;

/** Reads the one value and leaves everything else in the file alone. */
async function tokenIn(file: string): Promise<string | undefined> {
    try {
        return parseEnv(await readFile(file, 'utf8'))[TOKEN];
    } catch {
        return undefined;
    }
}
function inRepository(folder: string): boolean {
    const parent = path.dirname(folder);
    return existsSync(path.join(folder, '.git')) || (parent !== folder && inRepository(parent));
}
async function unprotected(file: string): Promise<boolean> {
    const folder = path.dirname(file);
    const env: NodeJS.ProcessEnv = {};
    // The user may ignore such files for all projects, in a configuration below the home folder.
    for (const name of ['PATH', 'HOME', 'XDG_CONFIG_HOME']) env[name] = process.env[name];
    try {
        await run('git', ['check-ignore', '--quiet', '--', path.basename(file)], {
            cwd: folder,
            env,
        });
        return false;
    } catch {
        // Git also fails outside of a repository. Inside of one a failure proves no protection.
        return inRepository(folder);
    }
}
/** A file that Git would take up, or already has, gives the token to everybody with the code. */
async function exposed(file: string): Promise<boolean> {
    // An ignored link may lead to a file that is not.
    const places = [file, await realpath(file)];
    const open = await Promise.all(places.map((place) => unprotected(place)));
    return open.includes(true);
}
export async function findToken(folder: string): Promise<string> {
    const own = process.env[TOKEN] ?? '';
    if (own !== '') return own;
    for (const file of files) {
        const place = path.resolve(folder, file);
        const token = (await tokenIn(place)) ?? '';
        if (token === '') continue;
        if (await exposed(place)) throw new LoginRequired('CLAUDE_TOKEN_EXPOSED');
        return token;
    }
    throw new LoginRequired('CLAUDE_TOKEN_REQUIRED');
}
