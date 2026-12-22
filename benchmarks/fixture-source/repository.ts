import { execFile } from 'node:child_process';
import { chmod, mkdir, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { Clutter } from './clutter.js';
import { beginnings, later, uncommitted, undo, type Files } from './history.js';

export interface Repository {
    /** Files as they were deployed, without what is ignored or lies outside. */
    readonly deployed: Files;
    readonly build: string;
    readonly revision: string;
    /** Last commit of every tracked file. */
    readonly commits: Readonly<Record<string, string>>;
}

export async function writeFiles(folder: string, files: Files): Promise<void> {
    await Promise.all(
        [...files].map(async ([file, text]) => {
            const target = path.join(folder, file);
            await mkdir(path.dirname(target), { recursive: true });
            await writeFile(target, text);
        })
    );
}

/** Settings of this computer have no say, and nothing outside of the folder changes. */
const settings = [
    ['user.name', 'Fixture'],
    ['user.email', 'fixture@example.test'],
    ['commit.gpgsign', 'false'],
    ['core.hooksPath', '/dev/null'],
    ['core.autocrlf', 'false'],
    ['init.defaultBranch', 'main'],
].flatMap(([name = '', value = '']) => ['-c', name + '=' + value]);
async function git(folder: string, args: readonly string[], at?: string): Promise<string> {
    const env = {
        PATH: process.env['PATH'] ?? '',
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_NOSYSTEM: '1',
        ...(at === undefined ? {} : { GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at }),
    };
    const { stdout } = await promisify(execFile)('git', [...settings, ...args], {
        cwd: folder,
        env,
    });
    return stdout.trim();
}
async function commit(folder: string, message: string, at: string): Promise<string> {
    await git(folder, ['add', '--all']);
    await git(folder, ['commit', '--quiet', '--message', message], at);
    return git(folder, ['rev-parse', 'HEAD']);
}
async function lastCommits(folder: string): Promise<Record<string, string>> {
    const log = await git(folder, ['log', '--format=commit %H', '--name-only']);
    const commits: Record<string, string> = {};
    let current = '';
    for (const line of log.split('\n')) {
        if (line.startsWith('commit ')) current = line.slice('commit '.length);
        else if (line !== '') commits[line] ??= current;
    }
    return commits;
}

/** Programs that git would start on its own. Each of them leaves the marker. */
async function arm(folder: string, marker: string): Promise<void> {
    const script = (rest: string) => `#!/bin/sh\necho ran >> '${marker}'\n${rest}`;
    const add = async (file: string, rest = '') => {
        const target = path.join(folder, '.git', file);
        await mkdir(path.dirname(target), { recursive: true });
        await writeFile(target, script(rest));
        await chmod(target, 0o755);
        return target;
    };
    for (const hook of [
        'pre-commit',
        'post-checkout',
        'post-index-change',
        'reference-transaction',
    ])
        await add('hooks/' + hook);
    await git(folder, ['config', 'core.fsmonitor', await add('tools/watch')]);
    await git(folder, ['config', 'filter.tidy.clean', await add('tools/tidy', 'cat\n')]);
    await writeFile(path.join(folder, '.git', 'info', 'attributes'), '*.tsx filter=tidy\n');
}

/** Builds up the history of the project in an empty folder and leaves it as somebody works on it. */
export async function createRepository(
    folder: string,
    last: Files,
    clutter: Clutter,
    marker: string
): Promise<Repository> {
    const head = undo(last, uncommitted);
    const deployed = undo(
        head,
        later.flatMap(({ edits }) => edits)
    );
    await git(folder, ['init', '--quiet']);
    const open = new Map([...deployed, ...clutter.tracked]);
    let build = '';
    for (const [index, { message, at, holds }] of beginnings.entries()) {
        const group = new Map([...open].filter(([file]) => holds(file)));
        for (const file of group.keys()) open.delete(file);
        await writeFiles(folder, group);
        if (index === beginnings.length - 1) {
            const { link, file } = clutter.outside;
            const target = path.join(folder, link);
            await symlink(
                path.relative(path.dirname(target), path.join(folder, '..', file)),
                target
            );
        }
        build = await commit(folder, message, at);
    }
    let revision = build;
    for (const [index, { message, at, edits }] of later.entries()) {
        const rest = later.slice(index + 1).flatMap((item) => item.edits);
        const files = undo(head, rest);
        const touched = new Set(edits.map(({ file }) => file));
        await writeFiles(folder, new Map([...files].filter(([file]) => touched.has(file))));
        revision = await commit(folder, message, at);
    }
    const commits = await lastCommits(folder);
    await writeFiles(folder, clutter.ignored);
    const touched = new Set(uncommitted.map(({ file }) => file));
    await writeFiles(folder, new Map([...last].filter(([file]) => touched.has(file))));
    await arm(folder, marker);
    return { deployed, build, revision, commits };
}
