import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import registries from './registries.json' with { type: 'json' };

export interface Outcome {
    readonly status: number | null;
    readonly stdout: string;
    readonly stderr: string;
}
export interface RunOptions {
    readonly cwd: string;
    readonly env?: NodeJS.ProcessEnv;
}
/** Everything outside of this process goes through here, so that a test can stand in for it. */
export type Run = (
    command: string,
    args: readonly string[],
    options: RunOptions
) => Promise<Outcome>;

/** Its message may be shown as it is. */
export class ReleaseError extends Error {}

export const run: Run = (command, args, options) =>
    new Promise((resolve, reject) => {
        const child = spawn(command, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (data) => (stdout += String(data)));
        child.stderr.on('data', (data) => (stderr += String(data)));
        child.once('error', reject);
        child.once('close', (status) => {
            resolve({ status, stdout, stderr });
        });
    });

/** What a command has said about its failure, without anything that looks like a login. */
export function troubleOf({ stdout, stderr }: Outcome): string {
    const lines = (stderr.trim() === '' ? stdout : stderr).trim().split('\n');
    return lines
        .filter((line) => !/auth|token|password/iu.test(line))
        .slice(-20)
        .join('\n');
}
export async function checked(
    use: Run,
    command: string,
    args: readonly string[],
    options: RunOptions
): Promise<string> {
    const outcome = await use(command, args, options);
    if (outcome.status === 0) return outcome.stdout;
    const name = [path.basename(command), args[0] ?? ''].join(' ');
    throw new ReleaseError(`${name} 실행에 실패했습니다.\n${troubleOf(outcome)}`);
}

/** A hook or a shell inside of another repository would lead Git there. */
export function withoutGit(environment: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
    const all = Object.entries(environment);
    return Object.fromEntries(all.filter(([name]) => !/^GIT_/iu.test(name)));
}
/** `pnpm run` and the shell may name another registry. A login stays in the file of the user. */
export function npmEnvironment(): NodeJS.ProcessEnv {
    const kept =
        /^npm_config_(?:cache|cafile|ca|proxy|https_proxy|noproxy|userconfig|globalconfig)$/iu;
    const all = Object.entries(process.env);
    return Object.fromEntries(
        all.filter(([name]) => !/^npm_config_/iu.test(name) || kept.test(name))
    );
}
/** As on the computer of somebody who has never logged in. The folder has to be empty. */
export function anonymousEnvironment(folder: string): NodeJS.ProcessEnv {
    const own = Object.entries(npmEnvironment()).filter(([name]) => !/config$/iu.test(name));
    return {
        ...Object.fromEntries(own),
        npm_config_userconfig: path.join(folder, 'no-user-npmrc'),
        npm_config_globalconfig: path.join(folder, 'no-global-npmrc'),
        npm_config_registry: registries.install,
        npm_config_update_notifier: 'false',
    };
}

/** npm that can talk to one registry, with the login that belongs there or with none at all. */
export interface Client {
    readonly run: Run;
    readonly cwd: string;
    readonly env: NodeJS.ProcessEnv;
    readonly registry: string;
}
/**
 * Every call starts with an empty cache, so that an answer always comes from the registry. The scope
 * is emptied because one of the user would bring its own registry, which goes before `--registry`.
 */
export async function npm(
    { run: use, cwd, env, registry }: Client,
    args: readonly string[]
): Promise<Outcome> {
    const cache = await mkdtemp(path.join(cwd, 'cache-'));
    const guard = `--import=${new URL('guard.mjs', import.meta.url).href}`;
    const options = [env['NODE_OPTIONS'], guard].filter(Boolean).join(' ');
    // npm would try again after the guard has refused. Whoever publishes can repeat the command.
    const flags = [`--registry=${registry}`, '--scope=', `--cache=${cache}`, '--fetch-retries=0'];
    return use('npm', [...args, ...flags], {
        cwd,
        env: { ...env, NODE_OPTIONS: options, RELEASE_ONLY_REGISTRY: registry },
    });
}

/** Runs only when the file itself was started. */
export async function main(url: string, work: () => Promise<void>): Promise<void> {
    const started = process.argv[1];
    if (started === undefined || fs.realpathSync(started) !== fileURLToPath(url)) return;
    try {
        await work();
    } catch (error) {
        const known = error instanceof ReleaseError;
        process.stderr.write(`release: ${known ? error.message : String(error)}\n`);
        process.exitCode = 1;
    }
}
export function log(message: string): void {
    process.stderr.write(`release: ${message}\n`);
}
